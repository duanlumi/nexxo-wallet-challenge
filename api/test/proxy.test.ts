// nexxo-fp: 4e9da741
// AC-AUTH-12: the per-IP sign-in limit keys on the real client address, with or without a trusted proxy.
import { afterAll, describe, expect, inject, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createPool } from '../src/db/pool.ts';
import { buildApp } from '../src/server.ts';
import { loadConfig } from '../src/config.ts';
import { DEFAULT_AUTH_LIMITS } from '../src/auth/routes.ts';

const AUTH = { origin: 'http://localhost:5173', rpId: 'localhost' };
const LIMITS = { ...DEFAULT_AUTH_LIMITS, ipMax: 2 };

describe('client address behind a proxy', () => {
  const pool = createPool(inject('databaseUrl'));
  afterAll(() => pool.end());

  const signInOptions = (app: FastifyInstance, remoteAddress: string, forwardedFor: string) =>
    app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/options',
      remoteAddress,
      headers: { 'x-forwarded-for': forwardedFor },
    });

  it('AC-AUTH-12 without trusted hops, X-Forwarded-For is ignored and a client cannot change its address', async () => {
    const app = await buildApp({ pool, auth: AUTH, authLimits: LIMITS });
    expect((await signInOptions(app, '10.1.0.1', '1.1.1.1')).statusCode).toBe(200);
    expect((await signInOptions(app, '10.1.0.1', '2.2.2.2')).statusCode).toBe(200);
    const third = await signInOptions(app, '10.1.0.1', '3.3.3.3');
    expect(third.statusCode).toBe(429);
    await app.close();
  });

  it('AC-AUTH-12 with one trusted hop, the address the proxy appended is the client', async () => {
    const app = await buildApp({ pool, auth: AUTH, authLimits: LIMITS, trustProxyHops: 1 });
    const proxy = '172.16.0.1';
    // A spoofed first entry does not help: the proxy appends the real address last.
    expect((await signInOptions(app, proxy, '9.9.9.9, 203.0.113.7')).statusCode).toBe(200);
    expect((await signInOptions(app, proxy, '8.8.8.8, 203.0.113.7')).statusCode).toBe(200);
    expect((await signInOptions(app, proxy, '7.7.7.7, 203.0.113.7')).statusCode).toBe(429);
    // Another client behind the same proxy has its own limit.
    expect((await signInOptions(app, proxy, '203.0.113.8')).statusCode).toBe(200);
    await app.close();
  });

  it('AC-AUTH-12 TRUST_PROXY_HOPS defaults to 0 and refuses invalid values', () => {
    const base = { DATABASE_URL: 'postgres://x', ORIGIN: 'http://localhost:3000', RP_ID: 'localhost' };
    expect(loadConfig(base).trustProxyHops).toBe(0);
    expect(loadConfig({ ...base, TRUST_PROXY_HOPS: '1' }).trustProxyHops).toBe(1);
    expect(() => loadConfig({ ...base, TRUST_PROXY_HOPS: '-1' })).toThrow(/TRUST_PROXY_HOPS/);
    expect(() => loadConfig({ ...base, TRUST_PROXY_HOPS: 'abc' })).toThrow(/TRUST_PROXY_HOPS/);
  });
});
