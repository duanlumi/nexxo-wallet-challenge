// nexxo-fp: 2eaf4ec9
// AC-OPS-02: migrations apply once, in filename order, one transaction each; a failure stops the run.
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type pg from 'pg';
import { createPool } from '../src/db/pool.ts';
import { migrate } from '../src/db/migrate.ts';
import { createTestDatabase, type TestDatabase } from './db.ts';

const run = promisify(execFile);
const CLI = path.join(import.meta.dirname, '..', 'src', 'db', 'migrate.ts');

async function tableExists(pool: pg.Pool, name: string): Promise<boolean> {
  const res = await pool.query('SELECT to_regclass($1) AS t', [name]);
  return res.rows[0].t !== null;
}

describe('migrate', () => {
  let db: TestDatabase;
  let pool: pg.Pool;
  let dir: string;

  beforeEach(async () => {
    db = await createTestDatabase();
    pool = createPool(db.url);
    dir = await mkdtemp(path.join(tmpdir(), 'wallet-migrations-'));
  });

  afterEach(async () => {
    await pool.end();
    await db.drop();
    await rm(dir, { recursive: true, force: true });
  });

  it('AC-OPS-02 applies files in filename order, once each, and records them', async () => {
    // 0002 depends on 0001, so it only succeeds in filename order.
    await writeFile(path.join(dir, '0002_b.sql'), 'CREATE TABLE b (a_id int REFERENCES a (id));');
    await writeFile(path.join(dir, '0001_a.sql'), 'CREATE TABLE a (id int PRIMARY KEY);');
    await writeFile(path.join(dir, 'notes.txt'), 'not a migration');

    expect(await migrate(pool, dir)).toEqual(['0001_a.sql', '0002_b.sql']);
    const recorded = await pool.query('SELECT name FROM schema_migrations ORDER BY name');
    expect(recorded.rows.map((r) => r.name)).toEqual(['0001_a.sql', '0002_b.sql']);

    expect(await migrate(pool, dir)).toEqual([]);
  });

  it('AC-OPS-02 rolls back a failing file and runs no later file', async () => {
    await writeFile(path.join(dir, '0001_ok.sql'), 'CREATE TABLE ok (id int);');
    await writeFile(path.join(dir, '0002_bad.sql'), 'CREATE TABLE half (id int); SELECT no_such_function();');
    await writeFile(path.join(dir, '0003_later.sql'), 'CREATE TABLE later (id int);');

    await expect(migrate(pool, dir)).rejects.toThrow(/0002_bad\.sql/);

    expect(await tableExists(pool, 'ok')).toBe(true);
    expect(await tableExists(pool, 'half')).toBe(false);
    expect(await tableExists(pool, 'later')).toBe(false);
    const recorded = await pool.query('SELECT name FROM schema_migrations ORDER BY name');
    expect(recorded.rows.map((r) => r.name)).toEqual(['0001_ok.sql']);
  });

  it('AC-OPS-02 command exits non-zero when a file fails', async () => {
    await writeFile(path.join(dir, '0001_bad.sql'), 'SELECT no_such_function();');
    const result = run(process.execPath, [CLI], {
      env: { ...process.env, DATABASE_URL: db.url, MIGRATIONS_DIR: dir },
    });
    await expect(result).rejects.toMatchObject({ code: 1 });
  });

  it('AC-OPS-02 command exits zero and applies pending files', async () => {
    await writeFile(path.join(dir, '0001_a.sql'), 'CREATE TABLE a (id int);');
    const { stdout } = await run(process.execPath, [CLI], {
      env: { ...process.env, DATABASE_URL: db.url, MIGRATIONS_DIR: dir },
    });
    expect(stdout).toContain('0001_a.sql');
    expect(await tableExists(pool, 'a')).toBe(true);
  });
});
