// nexxo-fp: 8a4220dd
// Shared by the money routes: error replies, the Idempotency-Key header and the idempotent write wrapper
// (AC-TRF-01, AC-TOP-01, AC-TRF-04).
//
// Idempotency rules, the same for POST /transfers and POST /topups:
//  - The `Idempotency-Key` header is required: 1 to 128 characters of A-Z a-z 0-9 _ . : -. Missing or invalid -> 422.
//  - Keys are scoped to the signed-in user, so two users can use the same key.
//  - The request hash covers method, path and the canonical (validated) body. Same key and same hash replays the
//    stored status and body (header `Idempotent-Replay: true`) and moves nothing; same key and another hash -> 409.
//  - Concurrent requests with one key are serialised by a transaction-level advisory lock on (user, key), so the
//    second one sees the first one's committed row and money moves once.
//  - The key row is written in the same transaction as the money movement and the audit record. A request that is
//    rejected (422 insufficient funds, limits, unknown recipient) rolls back and stores nothing, so the client may
//    retry the same key after fixing the cause.
import { createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';

const KEY_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;

/** A rejected request: the transaction rolls back and nothing is stored. */
export class Rejection extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'Rejection';
    this.status = status;
    this.code = code;
  }
}

export interface Success {
  status: number;
  body: Record<string, string>;
}

export function sendError(reply: FastifyReply, status: number, error: string, message: string) {
  return reply.code(status).send({ error, message });
}

export function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Returns the valid key, or null when the header is missing, repeated or malformed. */
export function readIdempotencyKey(request: FastifyRequest): string | null {
  const raw = request.headers['idempotency-key'];
  return typeof raw === 'string' && KEY_PATTERN.test(raw) ? raw : null;
}

export function hashRequest(method: string, path: string, canonicalBody: string): Buffer {
  return createHash('sha256').update(JSON.stringify([method, path, canonicalBody]), 'utf8').digest();
}

export interface IdempotentCall {
  userId: string;
  key: string;
  requestHash: Buffer;
  /** Runs inside the open transaction. Throw `Rejection` to refuse; anything else is a 500 and rolls back. */
  work: (client: pg.PoolClient) => Promise<Success>;
}

export async function runIdempotent(pool: pg.Pool, reply: FastifyReply, call: IdempotentCall) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`${call.userId}:${call.key}`]);
    const existing = await client.query<{ request_hash: Buffer; response_status: number; response_body: string }>(
      'SELECT request_hash, response_status, response_body FROM idempotency_keys WHERE user_id = $1 AND key = $2',
      [call.userId, call.key],
    );
    const first = existing.rows[0];
    if (first) {
      await client.query('ROLLBACK');
      if (!first.request_hash.equals(call.requestHash)) {
        return sendError(reply, 409, 'idempotency_key_reused', 'This Idempotency-Key was used with a different request');
      }
      return reply
        .code(first.response_status)
        .header('idempotent-replay', 'true')
        .type('application/json; charset=utf-8')
        .send(first.response_body);
    }

    const result = await call.work(client);
    const text = JSON.stringify(result.body);
    await client.query(
      'INSERT INTO idempotency_keys (user_id, key, request_hash, response_status, response_body) VALUES ($1, $2, $3, $4, $5)',
      [call.userId, call.key, call.requestHash, result.status, text],
    );
    await client.query('COMMIT');
    return reply.code(result.status).type('application/json; charset=utf-8').send(text);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    if (err instanceof Rejection) return sendError(reply, err.status, err.code, err.message);
    // The deferred ledger trigger is the last line of defence for AC-LED-05.
    if (isObject(err) && err.code === '23514' && err.constraint === 'user_balance_not_negative') {
      return sendError(reply, 422, 'insufficient_funds', 'Insufficient funds');
    }
    throw err;
  } finally {
    client.release();
  }
}
