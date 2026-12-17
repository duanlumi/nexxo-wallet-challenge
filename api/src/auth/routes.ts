// nexxo-fp: 32fbac31
// Passkey authentication routes, served under /api (AC-AUTH-01..04, AC-AUTH-06..10).
//
//   POST /auth/sign-up/options  {handle}        -> 200 WebAuthn creation options      (409 handle taken, 422 invalid)
//   POST /auth/sign-up/verify   {response}      -> 201 {handle, accountId} + cookie   (401 ceremony failed, 409 taken)
//   POST /auth/sign-in/options  (no body)       -> 200 WebAuthn request options (discoverable, no handle)
//   POST /auth/sign-in/verify   {response}      -> 200 {handle, accountId} + cookie   (401, 429 rate limited)
//   POST /auth/sign-out                         -> 204, session revoked, cookie cleared (401 without session)
//   GET  /me                                    -> 200 {handle, accountId}            (401 without session)
//
// Rate limiting (AC-AUTH-04), two layers on the sign-in routes:
//  - per IP: @fastify/rate-limit (in-memory, per process) on every sign-in route;
//  - per account: failed sign-ins per credential ID are stored in `signin_failures`; once a credential has
//    `accountMaxFailures` failures inside `accountWindowMs`, further attempts for it get 429 until the window passes.
//    This is database-backed so it holds across processes. Trade-off: someone who knows a credential ID can lock
//    that account out for the window; they still cannot sign in.
// Audit (AC-AUD-01): sign-up and sign-in success are appended to the audit chain in the same transaction as the
// user or session rows; a failed sign-in for a known credential appends `sign_in_failed` (unknown credentials are not
// audited, so anonymous traffic cannot grow the chain).
// Failure answers never say which check failed. Tokens and challenges are never logged.
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { randomUUID } from 'node:crypto';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyReply, preHandlerAsyncHookHandler } from 'fastify';
import type pg from 'pg';
import { appendAudit, type AuditEvent } from '../audit/audit.ts';
import { createUserAccount } from '../ledger/ledger.ts';
import { consumeChallenge, issueChallenge } from './challenges.ts';
import {
  clearSessionCookie,
  createSession,
  revokeSession,
  setSessionCookie,
} from './session.ts';

export interface AuthConfig {
  origin: string;
  rpId: string;
}

export interface AuthLimits {
  ipMax: number;
  ipWindowMs: number;
  accountMaxFailures: number;
  accountWindowMs: number;
}

export const DEFAULT_AUTH_LIMITS: AuthLimits = {
  ipMax: 30,
  ipWindowMs: 60_000,
  accountMaxFailures: 5,
  accountWindowMs: 15 * 60_000,
};

const RP_NAME = 'Nexxo Wallet';
const HANDLE_PATTERN = /^[a-z0-9_]{3,30}$/;

function invalid(reply: FastifyReply, message: string) {
  return reply.code(422).send({ error: 'invalid_input', message });
}

function ceremonyFailed(reply: FastifyReply) {
  return reply.code(401).send({ error: 'authentication_failed', message: 'Passkey verification failed' });
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Shape check only; the cryptographic checks are the library's. Returns the response and its challenge. */
function parseCeremonyBody<T extends { id: string; response: { clientDataJSON: string } }>(
  body: unknown,
): { response: T; challenge: string | null } | null {
  if (!isObject(body) || !isObject(body.response)) return null;
  const r = body.response;
  if (typeof r.id !== 'string' || typeof r.rawId !== 'string' || r.type !== 'public-key') return null;
  if (!isObject(r.response) || typeof r.response.clientDataJSON !== 'string') return null;
  let challenge: string | null = null;
  try {
    const client = JSON.parse(Buffer.from(r.response.clientDataJSON, 'base64url').toString('utf8')) as unknown;
    if (isObject(client) && typeof client.challenge === 'string') challenge = client.challenge;
  } catch {
    challenge = null;
  }
  return { response: r as unknown as T, challenge };
}

function uniqueViolation(err: unknown): string | null {
  if (isObject(err) && err.code === '23505' && typeof err.constraint === 'string') return err.constraint;
  return null;
}

async function auditInTransaction(pool: pg.Pool, event: AuditEvent): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await appendAudit(client, event);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

async function createSessionWithAudit(pool: pg.Pool, userId: string): Promise<string> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const token = await createSession(client, userId);
    await appendAudit(client, { kind: 'sign_in', actorUserId: userId, data: {} });
    await client.query('COMMIT');
    return token;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function authRoutes(
  app: FastifyInstance,
  pool: pg.Pool,
  config: AuthConfig,
  requireAuth: preHandlerAsyncHookHandler,
  limits: AuthLimits = DEFAULT_AUTH_LIMITS,
): Promise<void> {
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_req, context) => ({
      statusCode: 429,
      error: 'rate_limited',
      message: `Too many attempts, retry in ${Math.ceil(context.ttl / 1000)} seconds`,
    }),
  });
  const ipLimit = { rateLimit: { max: limits.ipMax, timeWindow: limits.ipWindowMs } };

  // --- Sign-up (AC-AUTH-06, AC-AUTH-09) ---------------------------------------------------------------------

  app.post('/auth/sign-up/options', { config: ipLimit }, async (request, reply) => {
    const handle = isObject(request.body) ? request.body.handle : undefined;
    if (typeof handle !== 'string' || !HANDLE_PATTERN.test(handle)) {
      return invalid(reply, 'handle must be 3 to 30 characters of a-z, 0-9 and _');
    }
    const taken = await pool.query('SELECT 1 FROM users WHERE handle = $1', [handle]);
    if (taken.rows.length > 0) return reply.code(409).send({ error: 'handle_taken', message: 'Handle already taken' });

    const userId = randomUUID();
    const challenge = await issueChallenge(pool, 'register', { handle, userId });
    return generateRegistrationOptions({
      rpName: RP_NAME,
      rpID: config.rpId,
      userName: handle,
      userID: Buffer.from(userId.replaceAll('-', ''), 'hex'),
      challenge: challenge.bytes,
      attestationType: 'none',
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
  });

  app.post('/auth/sign-up/verify', { config: ipLimit }, async (request, reply) => {
    const parsed = parseCeremonyBody<RegistrationResponseJSON>(request.body);
    if (!parsed) return invalid(reply, 'response must be a WebAuthn registration response');
    const consumed = parsed.challenge ? await consumeChallenge(pool, parsed.challenge, 'register') : null;
    if (!consumed || !consumed.handle || !consumed.userId) return ceremonyFailed(reply);

    let info;
    try {
      const result = await verifyRegistrationResponse({
        response: parsed.response,
        expectedChallenge: parsed.challenge!,
        expectedOrigin: config.origin,
        expectedRPID: config.rpId,
        requireUserVerification: true,
      });
      if (!result.verified) return ceremonyFailed(reply);
      info = result.registrationInfo;
    } catch {
      return ceremonyFailed(reply);
    }

    // AC-AUTH-09: user, passkey, USD account and session in one transaction.
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('INSERT INTO users (id, handle) VALUES ($1, $2)', [consumed.userId, consumed.handle]);
      await client.query(
        'INSERT INTO passkey_credentials (credential_id, user_id, public_key, counter, transports) VALUES ($1, $2, $3, $4, $5)',
        [
          info.credential.id,
          consumed.userId,
          Buffer.from(info.credential.publicKey),
          info.credential.counter,
          info.credential.transports ?? [],
        ],
      );
      const accountId = await createUserAccount(client, consumed.userId);
      const token = await createSession(client, consumed.userId);
      await appendAudit(client, { kind: 'sign_up', actorUserId: consumed.userId, data: { handle: consumed.handle } });
      await client.query('COMMIT');
      setSessionCookie(reply, token);
      return reply.code(201).send({ handle: consumed.handle, accountId });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      const constraint = uniqueViolation(err);
      if (constraint === 'users_handle_unique') {
        return reply.code(409).send({ error: 'handle_taken', message: 'Handle already taken' });
      }
      if (constraint === 'passkey_credentials_pkey') {
        return reply.code(409).send({ error: 'credential_taken', message: 'This passkey is already registered' });
      }
      throw err;
    } finally {
      client.release();
    }
  });

  // --- Sign-in (AC-AUTH-04, AC-AUTH-07, AC-AUTH-08) ---------------------------------------------------------

  app.post('/auth/sign-in/options', { config: ipLimit }, async () => {
    const challenge = await issueChallenge(pool, 'sign-in');
    return generateAuthenticationOptions({
      rpID: config.rpId,
      userVerification: 'required',
      challenge: challenge.bytes,
    });
  });

  app.post('/auth/sign-in/verify', { config: ipLimit }, async (request, reply) => {
    const parsed = parseCeremonyBody<AuthenticationResponseJSON>(request.body);
    if (!parsed) return invalid(reply, 'response must be a WebAuthn authentication response');
    const consumed = parsed.challenge ? await consumeChallenge(pool, parsed.challenge, 'sign-in') : null;
    if (!consumed) return ceremonyFailed(reply);

    const credentialId = parsed.response.id;
    const cred = await pool.query<{
      user_id: string;
      public_key: Buffer;
      counter: string;
      transports: string[];
    }>('SELECT user_id, public_key, counter, transports FROM passkey_credentials WHERE credential_id = $1', [
      credentialId,
    ]);
    const row = cred.rows[0];
    if (!row) return ceremonyFailed(reply);

    const failures = await pool.query<{ n: string }>(
      `SELECT count(*) AS n FROM signin_failures
        WHERE credential_id = $1 AND created_at > now() - ($2::bigint * interval '1 millisecond')`,
      [credentialId, limits.accountWindowMs],
    );
    if (Number(failures.rows[0]!.n) >= limits.accountMaxFailures) {
      return reply.code(429).send({ error: 'rate_limited', message: 'Too many failed attempts for this account' });
    }

    const storedCounter = Number(row.counter);
    const fail = async () => {
      await pool.query('DELETE FROM signin_failures WHERE created_at < now() - ($1::bigint * interval \'1 millisecond\')', [
        limits.accountWindowMs,
      ]);
      await pool.query('INSERT INTO signin_failures (credential_id) VALUES ($1)', [credentialId]);
      await auditInTransaction(pool, { kind: 'sign_in_failed', actorUserId: row.user_id, data: {} });
      return ceremonyFailed(reply);
    };

    let newCounter: number;
    try {
      const result = await verifyAuthenticationResponse({
        response: parsed.response,
        expectedChallenge: parsed.challenge!,
        expectedOrigin: config.origin,
        expectedRPID: config.rpId,
        credential: {
          id: credentialId,
          publicKey: new Uint8Array(row.public_key),
          counter: storedCounter,
          transports: row.transports as never,
        },
        requireUserVerification: true,
      });
      if (!result.verified) return fail();
      newCounter = result.authenticationInfo.newCounter;
    } catch {
      return fail();
    }

    // Store the new counter only if nobody advanced it meanwhile (a replay racing this request loses).
    const updated = await pool.query('UPDATE passkey_credentials SET counter = $1 WHERE credential_id = $2 AND counter = $3', [
      newCounter,
      credentialId,
      storedCounter,
    ]);
    if (updated.rowCount !== 1) return fail();

    // AC-AUD-01: the session and its audit record commit together.
    const token = await createSessionWithAudit(pool, row.user_id);
    const who = await pool.query<{ handle: string; account_id: string }>(
      `SELECT u.handle, a.id AS account_id FROM users u JOIN accounts a ON a.owner_id = u.id WHERE u.id = $1`,
      [row.user_id],
    );
    setSessionCookie(reply, token);
    return { handle: who.rows[0]!.handle, accountId: who.rows[0]!.account_id };
  });

  // --- Session (AC-AUTH-10) ---------------------------------------------------------------------------------

  app.post('/auth/sign-out', { preHandler: requireAuth }, async (request, reply) => {
    await revokeSession(pool, request.auth!.sessionId);
    clearSessionCookie(reply);
    return reply.code(204).send();
  });

  app.get('/me', { preHandler: requireAuth }, async (request) => {
    const { handle, accountId } = request.auth!;
    return { handle, accountId };
  });
}
