// nexxo-fp: 9bb75b98
// Test helper for the money endpoints: builds the app on the shared test database and signs users up through the
// real passkey routes, so every request carries a real session cookie.
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { DEFAULT_AUTH_LIMITS } from '../../src/auth/routes.ts';
import { createPool } from '../../src/db/pool.ts';
import { buildApp } from '../../src/server.ts';
import { SoftwareAuthenticator } from './authenticator.ts';

export const ORIGIN = 'http://localhost:5173';
export const RP_ID = 'localhost';

export interface TestWallet {
  pool: pg.Pool;
  app: FastifyInstance;
  close(): Promise<void>;
}

export async function startWallet(databaseUrl: string): Promise<TestWallet> {
  const pool = createPool(databaseUrl);
  const app = await buildApp({
    pool,
    auth: { origin: ORIGIN, rpId: RP_ID },
    authLimits: { ...DEFAULT_AUTH_LIMITS, ipMax: 100_000 },
  });
  return {
    pool,
    app,
    async close() {
      await app.close();
      await pool.end();
    },
  };
}

export interface TestUser {
  handle: string;
  userId: string;
  accountId: string;
  cookie: string;
  authn: SoftwareAuthenticator;
}

let counter = 0;
export function uniqueHandle(prefix = 'u'): string {
  counter += 1;
  return `${prefix}_${randomUUID().replaceAll('-', '').slice(0, 12)}_${counter}`.slice(0, 30);
}

export function cookieOf(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers['set-cookie'];
  const header = Array.isArray(raw) ? raw[0] : raw;
  return String(header).split(';')[0]!;
}

/** Signs a new user up through POST /api/auth/sign-up/*; returns the session cookie. */
export async function signUpUser(w: TestWallet, handle = uniqueHandle()): Promise<TestUser> {
  const authn = new SoftwareAuthenticator({ origin: ORIGIN, rpId: RP_ID });
  const opts = await w.app.inject({ method: 'POST', url: '/api/auth/sign-up/options', payload: { handle } });
  const verify = await w.app.inject({
    method: 'POST',
    url: '/api/auth/sign-up/verify',
    payload: { response: authn.createCredential(opts.json()) },
  });
  if (verify.statusCode !== 201) throw new Error(`sign-up failed: ${verify.statusCode} ${verify.body}`);
  const body = verify.json() as { accountId: string };
  const row = await w.pool.query<{ id: string }>('SELECT id FROM users WHERE handle = $1', [handle]);
  return { handle, userId: row.rows[0]!.id, accountId: body.accountId, cookie: cookieOf(verify), authn };
}

export interface MoneyRequest {
  cookie?: string;
  key?: string | null; // null: send no Idempotency-Key header
  body?: unknown;
}

function moneyRequest(w: TestWallet, method: 'POST', url: string, r: MoneyRequest) {
  const headers: Record<string, string> = {};
  if (r.cookie) headers.cookie = r.cookie;
  if (r.key !== null) headers['idempotency-key'] = r.key ?? randomUUID();
  return w.app.inject({ method, url, headers, payload: r.body as object | undefined });
}

export function transfer(w: TestWallet, r: MoneyRequest) {
  return moneyRequest(w, 'POST', '/api/transfers', r);
}

export function topUp(w: TestWallet, r: MoneyRequest) {
  return moneyRequest(w, 'POST', '/api/topups', r);
}

export function history(w: TestWallet, cookie: string | undefined, query = '') {
  return w.app.inject({ method: 'GET', url: `/api/history${query}`, headers: cookie ? { cookie } : {} });
}

/** Gives a user test money with valid top-ups of $1,000.00 (100000 cents) each. */
export async function fund(w: TestWallet, user: TestUser, cents: number): Promise<void> {
  let left = cents;
  while (left > 0) {
    const step = Math.min(left, 100_000);
    const res = await topUp(w, { cookie: user.cookie, body: { amount: String(step) } });
    if (res.statusCode !== 201) throw new Error(`fund failed: ${res.statusCode} ${res.body}`);
    left -= step;
  }
}

export async function balanceOf(w: TestWallet, accountId: string): Promise<bigint> {
  const res = await w.pool.query<{ b: string }>('SELECT COALESCE(SUM(amount), 0)::text AS b FROM postings WHERE account_id = $1', [
    accountId,
  ]);
  return BigInt(res.rows[0]!.b);
}
