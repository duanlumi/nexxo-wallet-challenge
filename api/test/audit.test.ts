// nexxo-fp: 12af6d76
// AC-AUD-01: the audit chain on a real database. Appends from sign-up, sign-in, top-up and transfer; chain links and
// hashes recomputed in the test from the documented serialisation (api/src/audit/audit.ts); concurrency; append-only
// triggers; tamper detection on a second database; and the verify command (api/src/audit/verify.ts).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type pg from 'pg';
import { verifyChain } from '../src/audit/audit.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPool } from '../src/db/pool.ts';
import { createTestDatabase, type TestDatabase } from './db.ts';
import { ORIGIN, RP_ID, fund, signUpUser, startWallet, topUp, transfer, type TestUser, type TestWallet } from './helpers/wallet.ts';
import { SoftwareAuthenticator, type AuthenticatorOverrides } from './helpers/authenticator.ts';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const VERIFY = path.join(ROOT, 'api', 'src', 'audit', 'verify.ts');
const GENESIS_HEX = '0'.repeat(64);

interface AuditRow {
  seq: string;
  kind: string;
  actor_user_id: string | null;
  payload: string;
  occurred_at: Date;
  prev_hash: Buffer;
  hash: Buffer;
}

/** Every audit row in sequence order. */
async function auditRows(pool: pg.Pool): Promise<AuditRow[]> {
  const r = await pool.query<AuditRow>(
    // ORDER BY the qualified bigint column: a bare `seq` would sort by the text alias (1, 10, 11, 2, ...).
    'SELECT audit_log.seq::text AS seq, kind, actor_user_id, payload, occurred_at, prev_hash, hash FROM audit_log ORDER BY audit_log.seq',
  );
  return r.rows;
}

/** The documented serialisation, written out independently of the production module. */
function documentedHash(r: Pick<AuditRow, 'prev_hash' | 'kind' | 'actor_user_id' | 'occurred_at' | 'payload'>): Buffer {
  const text = JSON.stringify([r.prev_hash.toString('hex'), r.kind, r.actor_user_id, r.occurred_at.toISOString(), r.payload]);
  return createHash('sha256').update(text, 'utf8').digest();
}

/** Asserts that every link of the chain is intact and every stored hash recomputes. */
function expectLinksAndHashes(rows: AuditRow[]): void {
  expect(rows[0]!.prev_hash.toString('hex')).toBe(GENESIS_HEX);
  for (let i = 1; i < rows.length; i++) {
    expect(rows[i]!.prev_hash.equals(rows[i - 1]!.hash)).toBe(true);
  }
  for (const r of rows) {
    expect(documentedHash(r).equals(r.hash)).toBe(true);
  }
}

/** Runs the verify command as a child process against the given database URL (or with no DATABASE_URL at all). */
function runVerify(databaseUrl?: string) {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && k !== 'DATABASE_URL') env[k] = v;
  }
  if (databaseUrl !== undefined) env.DATABASE_URL = databaseUrl;
  return spawnSync(process.execPath, [VERIFY], { cwd: ROOT, env, encoding: 'utf8', timeout: 60_000 });
}

/** Resolves with the error a refused statement raised, or fails the test if the statement succeeded. */
async function refusalOf(p: Promise<unknown>): Promise<{ code?: string; message?: string }> {
  const err = await p.then(
    () => null,
    (e: unknown) => e as { code?: string; message?: string },
  );
  expect(err, 'the statement must be refused').not.toBeNull();
  return err!;
}

async function expectAppendOnlyRefusal(p: Promise<unknown>): Promise<void> {
  const err = await refusalOf(p);
  expect(err.code).toBe('23001');
  expect(err.message).toMatch(/append-only/);
}

describe('AC-AUD-01 audit chain on a fresh database', () => {
  let db: TestDatabase;
  let w: TestWallet;
  let alice: TestUser;
  let bob: TestUser;

  beforeAll(async () => {
    db = await createTestDatabase();
    const p = createPool(db.url);
    try {
      await migrate(p);
    } finally {
      await p.end();
    }
    w = await startWallet(db.url);
  });

  afterAll(async () => {
    await w?.close();
    await db?.drop();
  });

  /** Signs in with a passkey through the real routes; returns the sign-in response. */
  async function signIn(authn: SoftwareAuthenticator, o?: AuthenticatorOverrides) {
    const opts = await w.app.inject({ method: 'POST', url: '/api/auth/sign-in/options' });
    const response = authn.getAssertion(opts.json(), o);
    return w.app.inject({ method: 'POST', url: '/api/auth/sign-in/verify', payload: { response } });
  }

  it('AC-AUD-01 an empty chain verifies with zero records', async () => {
    expect(await verifyChain(w.pool)).toEqual({ ok: true, records: 0 });
  });

  it('AC-AUD-01 sign-up appends one sign_up record with the new user as actor', async () => {
    const before = (await auditRows(w.pool)).length;
    alice = await signUpUser(w);
    const rows = await auditRows(w.pool);
    expect(rows).toHaveLength(before + 1);
    expect(rows.at(-1)).toMatchObject({ kind: 'sign_up', actor_user_id: alice.userId });
  });

  it('AC-AUD-01 a successful sign-in appends one sign_in record for that user', async () => {
    const before = (await auditRows(w.pool)).length;
    const res = await signIn(alice.authn);
    expect(res.statusCode).toBe(200);
    const rows = await auditRows(w.pool);
    expect(rows).toHaveLength(before + 1);
    expect(rows.at(-1)).toMatchObject({ kind: 'sign_in', actor_user_id: alice.userId });
  });

  it('AC-AUD-01 a failed sign-in for a known credential appends one sign_in_failed record and returns 401', async () => {
    const before = (await auditRows(w.pool)).length;
    const res = await signIn(alice.authn, { corruptSignature: true });
    expect(res.statusCode).toBe(401);
    const rows = await auditRows(w.pool);
    expect(rows).toHaveLength(before + 1);
    expect(rows.at(-1)).toMatchObject({ kind: 'sign_in_failed', actor_user_id: alice.userId });
  });

  it('AC-AUD-01 a failed sign-in for an unknown credential appends nothing', async () => {
    const stranger = new SoftwareAuthenticator({ origin: ORIGIN, rpId: RP_ID });
    const before = (await auditRows(w.pool)).length;
    const res = await signIn(stranger);
    expect(res.statusCode).toBe(401);
    expect(await auditRows(w.pool)).toHaveLength(before);
  });

  it('AC-AUD-01 a top-up appends one top_up record and a transfer appends one transfer record', async () => {
    bob = await signUpUser(w);
    const beforeTopUp = (await auditRows(w.pool)).length;
    await fund(w, alice, 1000);
    const afterTopUp = await auditRows(w.pool);
    expect(afterTopUp).toHaveLength(beforeTopUp + 1);
    expect(afterTopUp.at(-1)).toMatchObject({ kind: 'top_up', actor_user_id: alice.userId });

    const res = await transfer(w, { cookie: alice.cookie, body: { to: bob.handle, amount: '100' } });
    expect(res.statusCode).toBe(201);
    const afterTransfer = await auditRows(w.pool);
    expect(afterTransfer).toHaveLength(beforeTopUp + 2);
    expect(afterTransfer.at(-1)).toMatchObject({ kind: 'transfer', actor_user_id: alice.userId });
  });

  it('AC-AUD-01 a rejected transfer (insufficient funds, 422) appends nothing', async () => {
    const before = (await auditRows(w.pool)).length;
    const res = await transfer(w, { cookie: alice.cookie, body: { to: bob.handle, amount: '1000000' } });
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain('insufficient_funds');
    expect(await auditRows(w.pool)).toHaveLength(before);
  });

  it('AC-AUD-01 chain links: genesis first, each prev_hash is the previous hash, hashes recompute, head matches', async () => {
    const rows = await auditRows(w.pool);
    expect(rows.length).toBeGreaterThan(0);
    expectLinksAndHashes(rows);
    const head = await w.pool.query<{ last_hash: Buffer }>('SELECT last_hash FROM audit_head WHERE id = 1');
    expect(head.rows[0]!.last_hash.equals(rows.at(-1)!.hash)).toBe(true);
    expect(await verifyChain(w.pool)).toEqual({ ok: true, records: rows.length });
  });

  it('AC-AUD-01 12 parallel transfers and 4 parallel sign-ins keep one unforked chain with no 500', async () => {
    const sender = await signUpUser(w);
    await fund(w, sender, 1200);
    const recipients = await Promise.all(Array.from({ length: 12 }, () => signUpUser(w)));
    const signers = await Promise.all(Array.from({ length: 4 }, () => signUpUser(w)));
    const before = (await auditRows(w.pool)).length;

    const transfers = recipients.map((r) => transfer(w, { cookie: sender.cookie, body: { to: r.handle, amount: '100' } }));
    const signIns = signers.map((s) => signIn(s.authn));
    const results = await Promise.all([...transfers, ...signIns]);

    expect(results.map((r) => r.statusCode)).not.toContain(500);
    expect(results.slice(0, 12).map((r) => r.statusCode)).toEqual(Array(12).fill(201));
    expect(results.slice(12).map((r) => r.statusCode)).toEqual(Array(4).fill(200));

    const rows = await auditRows(w.pool);
    expect(rows).toHaveLength(before + 16);
    const forks = await w.pool.query('SELECT prev_hash FROM audit_log GROUP BY prev_hash HAVING count(*) > 1');
    expect(forks.rowCount).toBe(0);
    for (let i = 1; i < rows.length; i++) {
      expect(BigInt(rows[i]!.seq) > BigInt(rows[i - 1]!.seq)).toBe(true);
    }
    expectLinksAndHashes(rows);
    expect(await verifyChain(w.pool)).toEqual({ ok: true, records: rows.length });
  });

  it('AC-AUD-01 audit_log refuses UPDATE, DELETE and TRUNCATE from the connection user', async () => {
    const before = (await auditRows(w.pool)).length;
    await expectAppendOnlyRefusal(w.pool.query("UPDATE audit_log SET kind = 'x'"));
    await expectAppendOnlyRefusal(w.pool.query('DELETE FROM audit_log'));
    await expectAppendOnlyRefusal(w.pool.query('TRUNCATE audit_log'));
    expect(await auditRows(w.pool)).toHaveLength(before);
  });

  it('AC-AUD-01 idempotency_keys refuses UPDATE, DELETE and TRUNCATE from the connection user', async () => {
    const carol = await signUpUser(w);
    const res = await topUp(w, { cookie: carol.cookie, key: 'audit-append-only-1', body: { amount: '100' } });
    expect(res.statusCode).toBe(201);
    const keys = await w.pool.query<{ n: string }>('SELECT count(*)::text AS n FROM idempotency_keys');
    expect(Number(keys.rows[0]!.n)).toBeGreaterThan(0);
    await expectAppendOnlyRefusal(w.pool.query('UPDATE idempotency_keys SET response_status = 500'));
    await expectAppendOnlyRefusal(w.pool.query('DELETE FROM idempotency_keys'));
    await expectAppendOnlyRefusal(w.pool.query('TRUNCATE idempotency_keys'));
  });

  it('AC-AUD-01 the verify command exits 0 and prints Audit chain OK on the intact database', async () => {
    const res = runVerify(db.url);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('Audit chain OK');
  });

  it('AC-AUD-01 the verify command exits 1 when DATABASE_URL is missing', async () => {
    const res = runVerify(undefined);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('Missing environment variable DATABASE_URL');
  });
});

describe('AC-AUD-01 tamper detection on a dedicated database', () => {
  let tdb: TestDatabase;
  let tw: TestWallet;

  beforeAll(async () => {
    tdb = await createTestDatabase();
    const p = createPool(tdb.url);
    try {
      await migrate(p);
    } finally {
      await p.end();
    }
    tw = await startWallet(tdb.url);
  });

  afterAll(async () => {
    await tw?.close();
    await tdb?.drop();
  });

  /** Runs statements with the append-only trigger disabled, inside one transaction, then re-enables it. */
  async function tamper(fn: (c: pg.PoolClient) => Promise<unknown>): Promise<void> {
    const c = await tw.pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('ALTER TABLE audit_log DISABLE TRIGGER USER');
      await fn(c);
      await c.query('ALTER TABLE audit_log ENABLE TRIGGER USER');
      await c.query('COMMIT');
    } catch (err) {
      await c.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      c.release();
    }
  }

  beforeEach(async () => {
    const c = await tw.pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('ALTER TABLE audit_log DISABLE TRIGGER USER');
      await c.query('TRUNCATE audit_log RESTART IDENTITY');
      await c.query('UPDATE audit_head SET last_seq = NULL, last_hash = $1 WHERE id = 1', [Buffer.alloc(32)]);
      await c.query('ALTER TABLE audit_log ENABLE TRIGGER USER');
      await c.query('COMMIT');
    } catch (err) {
      await c.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      c.release();
    }
    for (let i = 0; i < 5; i++) {
      await signUpUser(tw);
    }
  });

  it('AC-AUD-01 the seeded five-record chain verifies before any tampering', async () => {
    const rows = await auditRows(tw.pool);
    expect(rows).toHaveLength(5);
    expectLinksAndHashes(rows);
    expect(await verifyChain(tw.pool)).toEqual({ ok: true, records: 5 });
  });

  it('AC-AUD-01 tamper (a): replacing a middle record payload breaks the chain at that record', async () => {
    const rows = await auditRows(tw.pool);
    const target = rows[2]!;
    await tamper((c) => c.query('UPDATE audit_log SET payload = $1 WHERE seq = $2', ['{"handle":"forged"}', target.seq]));
    expect(await verifyChain(tw.pool)).toMatchObject({ ok: false, brokenSeq: target.seq });
  });

  it('AC-AUD-01 tamper (b): editing a middle record field without recomputing its hash breaks the chain at that record', async () => {
    // Seeded records are sign-ups, which carry no amount; the edited field is the handle in the payload.
    const rows = await auditRows(tw.pool);
    const target = rows[2]!;
    const edited = target.payload.replace(/"handle":"[^"]*"/, '"handle":"mallory"');
    expect(edited).not.toBe(target.payload);
    await tamper((c) => c.query('UPDATE audit_log SET payload = $1 WHERE seq = $2', [edited, target.seq]));
    expect(await verifyChain(tw.pool)).toMatchObject({ ok: false, brokenSeq: target.seq });
  });

  it('AC-AUD-01 tamper (c): rewriting a middle record and recomputing its own hash breaks the next link', async () => {
    const rows = await auditRows(tw.pool);
    const n = rows[2]!;
    const next = rows[3]!;
    const forged = '{"handle":"forged"}';
    await tamper(async (c) => {
      const hash = documentedHash({
        prev_hash: n.prev_hash,
        kind: n.kind,
        actor_user_id: n.actor_user_id,
        occurred_at: n.occurred_at,
        payload: forged,
      });
      await c.query('UPDATE audit_log SET payload = $1, hash = $2 WHERE seq = $3', [forged, hash, n.seq]);
    });
    expect(await verifyChain(tw.pool)).toMatchObject({
      ok: false,
      brokenSeq: next.seq,
      reason: expect.stringMatching(/previous-hash/),
    });
  });

  it('AC-AUD-01 tamper (d): deleting a middle record breaks the chain at the record after it', async () => {
    const rows = await auditRows(tw.pool);
    await tamper((c) => c.query('DELETE FROM audit_log WHERE seq = $1', [rows[2]!.seq]));
    expect(await verifyChain(tw.pool)).toMatchObject({ ok: false, brokenSeq: rows[3]!.seq });
  });

  it('AC-AUD-01 tamper (e): deleting the newest record is reported against the chain head with no broken seq', async () => {
    const rows = await auditRows(tw.pool);
    await tamper((c) => c.query('DELETE FROM audit_log WHERE seq = $1', [rows[4]!.seq]));
    expect(await verifyChain(tw.pool)).toMatchObject({
      ok: false,
      brokenSeq: null,
      reason: expect.stringMatching(/head/),
    });
  });

  it('AC-AUD-01 the verify command exits 1 and names the broken seq on the tampered database', async () => {
    const rows = await auditRows(tw.pool);
    const seq = rows[2]!.seq;
    await tamper((c) => c.query('UPDATE audit_log SET payload = $1 WHERE seq = $2', ['{"handle":"forged"}', seq]));
    const res = runVerify(tdb.url);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain(`BROKEN at record seq ${seq}`);
  });
});
