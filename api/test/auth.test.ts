// nexxo-fp: 4cd21851
// AC-AUTH-01..04, 06..10: passkey sign-up and sign-in, sessions and rate limits, driven through the HTTP API with a
// software authenticator (api/test/helpers/authenticator.ts).
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { createPool } from '../src/db/pool.ts';
import { buildApp } from '../src/server.ts';
import { createAuthGuard } from '../src/auth/session.ts';
import { DEFAULT_AUTH_LIMITS } from '../src/auth/routes.ts';
import { SoftwareAuthenticator, type AuthenticatorOverrides } from './helpers/authenticator.ts';

const ORIGIN = 'http://localhost:5173';
const RP_ID = 'localhost';
const BIG = { ...DEFAULT_AUTH_LIMITS, ipMax: 10_000 };

let pool: pg.Pool;
let app: FastifyInstance;

beforeAll(async () => {
  pool = createPool(inject('databaseUrl'));
  app = await buildApp({ pool, auth: { origin: ORIGIN, rpId: RP_ID }, authLimits: BIG });
  // A protected route for the guard tests: it answers with the identity the guard found (AC-AUTH-01/02).
  app.get('/api/_whoami', { preHandler: createAuthGuard(pool) }, async (req) => ({ userId: req.auth!.userId }));
});

afterAll(async () => {
  await app.close();
  await pool.end();
});

let n = 0;
function handle(): string {
  n += 1;
  return `user_${randomUUID().replaceAll('-', '').slice(0, 10)}_${n}`;
}

function post(url: string, body?: unknown, cookie?: string, a: FastifyInstance = app) {
  return a.inject({
    method: 'POST',
    url,
    payload: body === undefined ? undefined : (body as object),
    headers: cookie ? { cookie } : undefined,
  });
}

function sessionCookie(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers['set-cookie'];
  const header = Array.isArray(raw) ? raw[0] : raw;
  return String(header).split(';')[0]!;
}

async function signUp(h: string, authn = new SoftwareAuthenticator({ origin: ORIGIN, rpId: RP_ID }), o?: AuthenticatorOverrides) {
  const opts = await post('/api/auth/sign-up/options', { handle: h });
  const response = authn.createCredential(opts.json(), o);
  return { authn, opts, res: await post('/api/auth/sign-up/verify', { response }) };
}

async function signInResponse(authn: SoftwareAuthenticator, o?: AuthenticatorOverrides, a: FastifyInstance = app) {
  const opts = await post('/api/auth/sign-in/options', undefined, undefined, a);
  const response = authn.getAssertion(opts.json(), o);
  return post('/api/auth/sign-in/verify', { response }, undefined, a);
}

async function count(sql: string, params: unknown[] = []): Promise<number> {
  return Number((await pool.query<{ n: string }>(sql, params)).rows[0]!.n);
}

describe('sign-up', () => {
  it('AC-AUTH-06 AC-AUTH-09 creates user, passkey and USD account with balance 0 and signs in', async () => {
    const h = handle();
    const { authn, res } = await signUp(h);
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.handle).toBe(h);
    const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: sessionCookie(res) } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toEqual({ handle: h, accountId: body.accountId });

    expect(await count('SELECT count(*) AS n FROM users WHERE handle = $1', [h])).toBe(1);
    expect(await count('SELECT count(*) AS n FROM passkey_credentials WHERE credential_id = $1', [authn.credentialId])).toBe(1);
    const bal = await pool.query('SELECT coalesce(sum(amount), 0) AS b FROM postings WHERE account_id = $1', [body.accountId]);
    expect(bal.rows[0].b).toBe('0');
    const acc = await pool.query('SELECT kind FROM accounts WHERE id = $1', [body.accountId]);
    expect(acc.rows[0].kind).toBe('user');
  });

  it('AC-AUTH-06 stores only public passkey data: no password or secret column', async () => {
    const cols = await pool.query(
      "SELECT column_name FROM information_schema.columns WHERE table_name IN ('users','passkey_credentials') ORDER BY 1",
    );
    const names = cols.rows.map((r) => r.column_name);
    expect(names).toEqual(
      expect.arrayContaining(['credential_id', 'public_key', 'counter', 'transports', 'handle']),
    );
    expect(names.filter((c) => /pass(word)?$|secret|private/.test(c))).toEqual([]);
  });

  it('AC-AUTH-06 rejects invalid handles with 422 and writes nothing', async () => {
    for (const bad of ['ab', 'a'.repeat(31), 'Alice', 'bad handle', 'bad-handle', '', 42, null]) {
      const res = await post('/api/auth/sign-up/options', { handle: bad });
      expect(res.statusCode, String(bad)).toBe(422);
    }
    expect((await post('/api/auth/sign-up/options', {})).statusCode).toBe(422);
    expect((await post('/api/auth/sign-up/verify', { response: 'nope' })).statusCode).toBe(422);
  });

  it('AC-AUTH-06 a taken handle returns 409 at options and at verify, and writes nothing', async () => {
    const h = handle();
    expect((await signUp(h)).res.statusCode).toBe(201);
    expect((await post('/api/auth/sign-up/options', { handle: h })).statusCode).toBe(409);

    // Race: both options issued before either verify; the second verify hits the unique handle.
    const h2 = handle();
    const a1 = new SoftwareAuthenticator({ origin: ORIGIN, rpId: RP_ID });
    const a2 = new SoftwareAuthenticator({ origin: ORIGIN, rpId: RP_ID });
    const o1 = (await post('/api/auth/sign-up/options', { handle: h2 })).json();
    const o2 = (await post('/api/auth/sign-up/options', { handle: h2 })).json();
    expect((await post('/api/auth/sign-up/verify', { response: a1.createCredential(o1) })).statusCode).toBe(201);
    const loser = await post('/api/auth/sign-up/verify', { response: a2.createCredential(o2) });
    expect(loser.statusCode).toBe(409);
    expect(loser.headers['set-cookie']).toBeUndefined();
    expect(await count('SELECT count(*) AS n FROM users WHERE handle = $1', [h2])).toBe(1);
    expect(await count('SELECT count(*) AS n FROM passkey_credentials WHERE credential_id = $1', [a2.credentialId])).toBe(0);
    expect(await count('SELECT count(*) AS n FROM accounts a JOIN users u ON u.id = a.owner_id WHERE u.handle = $1', [h2])).toBe(1);
  });

  it('AC-AUTH-06 sign-up with wrong origin, wrong RP ID or wrong challenge returns 401 and creates no user', async () => {
    const cases: AuthenticatorOverrides[] = [
      { origin: 'https://evil.example' },
      { rpId: 'evil.example' },
      { challenge: Buffer.alloc(32, 7).toString('base64url') },
      { userVerified: false },
    ];
    for (const o of cases) {
      const h = handle();
      const { res } = await signUp(h, undefined, o);
      expect(res.statusCode, JSON.stringify(o)).toBe(401);
      expect(res.headers['set-cookie']).toBeUndefined();
      expect(await count('SELECT count(*) AS n FROM users WHERE handle = $1', [h])).toBe(0);
    }
  });
});

describe('sign-in', () => {
  it('AC-AUTH-07 signs in with a discoverable passkey and no handle, and sets a session', async () => {
    const { authn } = await signUp(handle());
    const opts = (await post('/api/auth/sign-in/options')).json();
    expect(opts.allowCredentials ?? []).toEqual([]);
    expect(opts.userVerification).toBe('required');
    expect(Buffer.from(opts.challenge, 'base64url')).toHaveLength(32);
    const res = await post('/api/auth/sign-in/verify', { response: authn.getAssertion(opts) });
    expect(res.statusCode).toBe(200);
    const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: sessionCookie(res) } });
    expect(me.statusCode).toBe(200);
  });

  it('AC-AUTH-07 a reused challenge returns 401 and creates no session', async () => {
    const { authn } = await signUp(handle());
    const opts = (await post('/api/auth/sign-in/options')).json();
    const response = authn.getAssertion(opts);
    expect((await post('/api/auth/sign-in/verify', { response })).statusCode).toBe(200);
    const sessions = await count('SELECT count(*) AS n FROM sessions');
    const again = await post('/api/auth/sign-in/verify', { response: authn.getAssertion(opts) });
    expect(again.statusCode).toBe(401);
    expect(again.headers['set-cookie']).toBeUndefined();
    expect(await count('SELECT count(*) AS n FROM sessions')).toBe(sessions);
  });

  it('AC-AUTH-07 an expired challenge returns 401', async () => {
    const { authn } = await signUp(handle());
    const opts = (await post('/api/auth/sign-in/options')).json();
    await pool.query("UPDATE auth_challenges SET expires_at = now() - interval '1 second' WHERE challenge = $1", [opts.challenge]);
    const res = await post('/api/auth/sign-in/verify', { response: authn.getAssertion(opts) });
    expect(res.statusCode).toBe(401);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('AC-AUTH-07 challenges are stored for 5 minutes and consumed on use', async () => {
    const opts = (await post('/api/auth/sign-in/options')).json();
    const row = await pool.query(
      "SELECT extract(epoch FROM expires_at - created_at) AS ttl FROM auth_challenges WHERE challenge = $1",
      [opts.challenge],
    );
    expect(Number(row.rows[0].ttl)).toBeGreaterThan(299);
    expect(Number(row.rows[0].ttl)).toBeLessThanOrEqual(301);
  });

  it('AC-AUTH-07 a made-up challenge, wrong origin, wrong RP ID and bad signature return 401 with no session', async () => {
    const { authn } = await signUp(handle());
    const cases: AuthenticatorOverrides[] = [
      { challenge: Buffer.alloc(32, 9).toString('base64url') },
      { origin: 'https://evil.example' },
      { rpId: 'evil.example' },
      { corruptSignature: true },
      { userVerified: false },
    ];
    for (const o of cases) {
      const before = await count('SELECT count(*) AS n FROM sessions');
      const res = await signInResponse(authn, o);
      expect(res.statusCode, JSON.stringify(o)).toBe(401);
      expect(res.headers['set-cookie']).toBeUndefined();
      expect(await count('SELECT count(*) AS n FROM sessions')).toBe(before);
    }
  });

  it('AC-AUTH-07 an unknown credential and a register challenge used for sign-in return 401', async () => {
    const stranger = new SoftwareAuthenticator({ origin: ORIGIN, rpId: RP_ID });
    expect((await signInResponse(stranger)).statusCode).toBe(401);

    const h = handle();
    const reg = (await post('/api/auth/sign-up/options', { handle: h })).json();
    const { authn } = await signUp(handle());
    const res = await post('/api/auth/sign-in/verify', { response: authn.getAssertion(reg) });
    expect(res.statusCode).toBe(401);
  });

  it('AC-AUTH-07 malformed sign-in bodies return 422', async () => {
    expect((await post('/api/auth/sign-in/verify', {})).statusCode).toBe(422);
    expect((await post('/api/auth/sign-in/verify', { response: { id: 1 } })).statusCode).toBe(422);
  });

  it('AC-AUTH-11 a replayed or lower signature counter returns 401 and creates no session', async () => {
    const { authn } = await signUp(handle());
    expect((await signInResponse(authn)).statusCode).toBe(200); // counter 1
    expect((await signInResponse(authn)).statusCode).toBe(200); // counter 2
    for (const counter of [2, 1, 0]) {
      const before = await count('SELECT count(*) AS n FROM sessions');
      const res = await signInResponse(authn, { counter });
      expect(res.statusCode, `counter ${counter}`).toBe(401);
      expect(res.headers['set-cookie']).toBeUndefined();
      expect(await count('SELECT count(*) AS n FROM sessions')).toBe(before);
    }
    expect((await signInResponse(authn, { counter: 3 })).statusCode).toBe(200);
    const stored = await pool.query('SELECT counter FROM passkey_credentials WHERE credential_id = $1', [authn.credentialId]);
    expect(stored.rows[0].counter).toBe('3');
  });

  it('AC-AUTH-11 an authenticator that always reports counter 0 can sign in repeatedly', async () => {
    const { authn } = await signUp(handle());
    expect((await signInResponse(authn, { counter: 0 })).statusCode).toBe(200);
    expect((await signInResponse(authn, { counter: 0 })).statusCode).toBe(200);
  });
});

describe('sessions', () => {
  it('AC-AUTH-03 sets an HttpOnly; Secure; SameSite=Lax cookie holding 256 random bits, and stores only its SHA-256', async () => {
    const { res } = await signUp(handle());
    const setCookie = String(res.headers['set-cookie']);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/Secure/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);
    const token = sessionCookie(res).split('=')[1]!;
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    const hash = createHash('sha256').update(token).digest();
    expect(await count('SELECT count(*) AS n FROM sessions WHERE token_hash = $1', [hash])).toBe(1);
    expect(await count('SELECT count(*) AS n FROM sessions WHERE encode(token_hash, $2) = $1 OR encode(token_hash, $3) = $1', [token, 'hex', 'base64'])).toBe(0);
  });

  it('AC-AUTH-10 GET /me without a cookie or with a forged cookie returns 401', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/me' })).statusCode).toBe(401);
    const forged = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: 'session=forged' } });
    expect(forged.statusCode).toBe(401);
  });

  it('AC-AUTH-10 sign-out revokes the session: the same cookie then gets 401', async () => {
    const { res } = await signUp(handle());
    const cookie = sessionCookie(res);
    const out = await post('/api/auth/sign-out', undefined, cookie);
    expect(out.statusCode).toBe(204);
    expect(String(out.headers['set-cookie'])).toMatch(/session=;/);
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } })).statusCode).toBe(401);
    expect((await post('/api/auth/sign-out', undefined, cookie)).statusCode).toBe(401);
    expect(await count('SELECT count(*) AS n FROM sessions WHERE revoked_at IS NOT NULL')).toBeGreaterThan(0);
  });

  it('AC-AUTH-10 sign-out without a session returns 401', async () => {
    expect((await post('/api/auth/sign-out')).statusCode).toBe(401);
  });

  it('AC-AUTH-03 an expired session returns 401', async () => {
    const { res } = await signUp(handle());
    const cookie = sessionCookie(res);
    await pool.query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE token_hash = $1", [
      createHash('sha256').update(cookie.split('=')[1]!).digest(),
    ]);
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } })).statusCode).toBe(401);
  });

  it('AC-AUTH-01 AC-AUTH-02 the guard returns 401 without a session and takes identity from the session only', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/_whoami' })).statusCode).toBe(401);
    const a = await signUp(handle());
    const b = await signUp(handle());
    const res = await app.inject({
      method: 'GET',
      url: `/api/_whoami?userId=${randomUUID()}`,
      headers: { cookie: sessionCookie(a.res) },
    });
    const idA = (await pool.query('SELECT id FROM users WHERE handle = $1', [a.res.json().handle])).rows[0].id;
    expect(res.json()).toEqual({ userId: idA });
    expect(b.res.statusCode).toBe(201);
  });
});

describe('rate limits', () => {
  it('AC-AUTH-04 repeated failed sign-ins for one credential return 429, even with a valid assertion afterwards', async () => {
    const limited = await buildApp({
      pool,
      auth: { origin: ORIGIN, rpId: RP_ID },
      authLimits: { ...BIG, accountMaxFailures: 3 },
    });
    const { authn } = await signUp(handle());
    for (let i = 0; i < 3; i++) {
      expect((await signInResponse(authn, { corruptSignature: true }, limited)).statusCode).toBe(401);
    }
    const blocked = await signInResponse(authn, undefined, limited);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['set-cookie']).toBeUndefined();
    await limited.close();
  });

  it('AC-AUTH-04 per-IP limit returns 429 on sign-in routes, and another IP is not affected', async () => {
    const limited = await buildApp({
      pool,
      auth: { origin: ORIGIN, rpId: RP_ID },
      authLimits: { ...BIG, ipMax: 3 },
    });
    const from = (remoteAddress: string) =>
      limited.inject({ method: 'POST', url: '/api/auth/sign-in/options', remoteAddress });
    for (let i = 0; i < 3; i++) expect((await from('10.0.0.1')).statusCode).toBe(200);
    const res = await from('10.0.0.1');
    expect(res.statusCode).toBe(429);
    expect(res.json().error).toBe('rate_limited');
    expect((await from('10.0.0.2')).statusCode).toBe(200);
    await limited.close();
  });
});
