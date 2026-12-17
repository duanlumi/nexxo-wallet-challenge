// nexxo-fp: 67fba1be
// Sessions and the authentication guard (AC-AUTH-01, AC-AUTH-02, AC-AUTH-03, AC-AUTH-10).
// The token is 32 random bytes (256 bits) sent in an HttpOnly; Secure; SameSite=Lax cookie. Only its SHA-256 is
// stored: the token is random, so a fast hash is enough to make a leaked database row useless. The user identity
// for every protected route comes from this session and nowhere else.
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyReply, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import type pg from 'pg';

export const SESSION_COOKIE = 'session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** The signed-in user, set on `request.auth` by the guard. */
export interface AuthContext {
  sessionId: string;
  userId: string;
  handle: string;
  accountId: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthContext;
  }
}

function hashToken(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}

/** Creates a session for userId and returns the raw token (shown once, never stored). */
export async function createSession(db: pg.Pool | pg.PoolClient, userId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [
    hashToken(token),
    userId,
    new Date(Date.now() + SESSION_TTL_MS),
  ]);
  return token;
}

export function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
}

/** Looks up a live (not revoked, not expired) session by raw token. */
export async function findSession(pool: pg.Pool, token: string | undefined): Promise<AuthContext | null> {
  if (!token) return null;
  const res = await pool.query<{ session_id: string; user_id: string; handle: string; account_id: string }>(
    `SELECT s.id AS session_id, u.id AS user_id, u.handle, a.id AS account_id
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       JOIN accounts a ON a.owner_id = u.id AND a.kind = 'user'
      WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()`,
    [hashToken(token)],
  );
  const row = res.rows[0];
  if (!row) return null;
  return { sessionId: row.session_id, userId: row.user_id, handle: row.handle, accountId: row.account_id };
}

export async function revokeSession(pool: pg.Pool, sessionId: string): Promise<void> {
  await pool.query('UPDATE sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL', [sessionId]);
}

/**
 * Guard for every money and history route: `{ preHandler: requireAuth }`. Replies 401 without a valid session and
 * otherwise sets `request.auth`. Handlers must take the user from `request.auth`, never from the request.
 */
export function createAuthGuard(pool: pg.Pool): preHandlerAsyncHookHandler {
  return async function requireAuth(request: FastifyRequest, reply: FastifyReply) {
    const auth = await findSession(pool, request.cookies[SESSION_COOKIE]);
    if (!auth) {
      return reply.code(401).send({ error: 'unauthorized', message: 'Sign in required' });
    }
    request.auth = auth;
  };
}
