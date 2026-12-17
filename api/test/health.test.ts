// nexxo-fp: 7efe586b
// AC-OPS-01: health endpoint reports database reachability.
import { afterAll, describe, expect, inject, it } from 'vitest';
import pg from 'pg';
import { createPool } from '../src/db/pool.ts';
import { buildApp } from '../src/server.ts';

const AUTH = { origin: 'http://localhost:5173', rpId: 'localhost' };

describe('GET /api/health', () => {
  const pool = createPool(inject('databaseUrl'));
  afterAll(() => pool.end());

  it('AC-OPS-01 returns 200 ok without sign-in when the database answers', async () => {
    const app = await buildApp({ pool, auth: AUTH });
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
    await app.close();
  });

  it('AC-OPS-01 returns 503 unavailable when the database does not answer', async () => {
    const deadPool = new pg.Pool({
      connectionString: 'postgres://nobody:none@127.0.0.1:1/none',
      connectionTimeoutMillis: 500,
    });
    const app = await buildApp({ pool: deadPool, auth: AUTH });
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ status: 'unavailable' });
    await app.close();
    await deadPool.end();
  });
});
