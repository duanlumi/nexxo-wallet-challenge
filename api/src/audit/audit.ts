// nexxo-fp: acef8a81
// Audit chain (AC-AUD-01). Every money change and sign-in event appends one record to `audit_log`; each record
// stores the SHA-256 of the record before it, so changing or removing any record breaks every link after it.
//
// Canonical serialisation (what the hash covers), all text UTF-8:
//   hash = SHA-256( JSON.stringify([prevHashHex, kind, actorUserId | null, occurredAtIso, payloadText]) )
//   - prevHashHex   64 lowercase hex characters; the first record uses 64 zeros (genesis)
//   - occurredAtIso Date.toISOString() of a millisecond-precision Date (exact round trip through timestamptz)
//   - payloadText   JSON of the event data with object keys sorted at every level, no whitespace; values are
//                   strings, booleans, null or nested objects (amounts are digit strings, never numbers)
// A JSON array of strings is unambiguous, so no field can be shifted into another.
//
// Concurrency: appendAudit locks the single `audit_head` row (FOR UPDATE) and holds it until the caller's
// transaction ends, so appends are serialised and the chain never forks. It calls SET CONSTRAINTS ALL IMMEDIATE
// first: that runs the deferred ledger checks (which lock account rows) while the caller still holds only account
// locks, so no transaction ever waits for an account while holding the audit head (no deadlock). Call it after
// every posting of the transaction is written; it is the last statement before COMMIT.
import { createHash } from 'node:crypto';
import type pg from 'pg';

export const GENESIS_HASH = Buffer.alloc(32);

export type AuditKind = 'sign_up' | 'sign_in' | 'sign_in_failed' | 'transfer' | 'top_up';

export type AuditValue = string | boolean | null | AuditValue[] | { [key: string]: AuditValue };

/** JSON with sorted keys and no whitespace. */
export function canonicalJson(value: AuditValue): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k]!)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export interface AuditFields {
  prevHash: Buffer;
  kind: string;
  actorUserId: string | null;
  occurredAt: Date;
  payload: string;
}

export function computeAuditHash(f: AuditFields): Buffer {
  const text = JSON.stringify([f.prevHash.toString('hex'), f.kind, f.actorUserId, f.occurredAt.toISOString(), f.payload]);
  return createHash('sha256').update(text, 'utf8').digest();
}

export interface AuditEvent {
  kind: AuditKind;
  actorUserId: string | null;
  data: { [key: string]: AuditValue };
}

/** Appends one record to the chain inside the caller's open transaction. Returns its sequence number. */
export async function appendAudit(client: pg.PoolClient, event: AuditEvent): Promise<string> {
  await client.query('SET CONSTRAINTS ALL IMMEDIATE');
  const head = await client.query<{ last_hash: Buffer }>('SELECT last_hash FROM audit_head WHERE id = 1 FOR UPDATE');
  const prevHash = head.rows[0]!.last_hash;
  const occurredAt = new Date();
  const payload = canonicalJson(event.data);
  const hash = computeAuditHash({ prevHash, kind: event.kind, actorUserId: event.actorUserId, occurredAt, payload });
  const inserted = await client.query<{ seq: string }>(
    `INSERT INTO audit_log (kind, actor_user_id, payload, occurred_at, prev_hash, hash)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING seq::text AS seq`,
    [event.kind, event.actorUserId, payload, occurredAt, prevHash, hash],
  );
  const seq = inserted.rows[0]!.seq;
  await client.query('UPDATE audit_head SET last_seq = $1, last_hash = $2 WHERE id = 1', [seq, hash]);
  return seq;
}

export type VerifyResult =
  | { ok: true; records: number }
  | { ok: false; records: number; brokenSeq: string | null; reason: string };

/**
 * Walks the chain in sequence order and reports the first broken link: a record whose stored previous hash is not
 * the hash of the record before it, whose own hash does not match its content, or (after the last record) a chain
 * head that does not match the newest record, which catches removed trailing records.
 */
export async function verifyChain(db: pg.Pool | pg.PoolClient): Promise<VerifyResult> {
  const rows = await db.query<{
    seq: string;
    kind: string;
    actor_user_id: string | null;
    payload: string;
    occurred_at: Date;
    prev_hash: Buffer;
    hash: Buffer;
  }>('SELECT seq::text AS seq, kind, actor_user_id, payload, occurred_at, prev_hash, hash FROM audit_log ORDER BY audit_log.seq');
  let expectedPrev: Buffer = GENESIS_HASH;
  let count = 0;
  for (const r of rows.rows) {
    count += 1;
    if (!r.prev_hash.equals(expectedPrev)) {
      return { ok: false, records: count, brokenSeq: r.seq, reason: 'previous-hash link does not match the record before it' };
    }
    const recomputed = computeAuditHash({
      prevHash: r.prev_hash,
      kind: r.kind,
      actorUserId: r.actor_user_id,
      occurredAt: r.occurred_at,
      payload: r.payload,
    });
    if (!recomputed.equals(r.hash)) {
      return { ok: false, records: count, brokenSeq: r.seq, reason: 'record content does not match its stored hash' };
    }
    expectedPrev = r.hash;
  }
  const head = await db.query<{ last_hash: Buffer }>('SELECT last_hash FROM audit_head WHERE id = 1');
  if (!head.rows[0]!.last_hash.equals(expectedPrev)) {
    return { ok: false, records: count, brokenSeq: null, reason: 'chain head does not match the newest record (records removed from the end)' };
  }
  return { ok: true, records: count };
}
