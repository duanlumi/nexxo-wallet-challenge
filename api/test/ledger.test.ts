// nexxo-fp: 1d72d22d
// AC-LED-02..05: ledger invariants, checked by the database and by the ledger module (api/src/ledger/ledger.ts).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type pg from 'pg';
import { createPool } from '../src/db/pool.ts';
import {
  createUserAccount,
  getBalance,
  getFundingAccountId,
  LedgerError,
  postEntry,
  reverseEntry,
  transferEntry,
  type Posting,
} from '../src/ledger/ledger.ts';

let pool: pg.Pool;

beforeAll(() => {
  pool = createPool(inject('databaseUrl'));
});

afterAll(async () => {
  await pool.end();
});

/** Runs fn in its own transaction on a dedicated client; rolls back and rethrows on failure. */
async function inTx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const result = await fn(c);
    await c.query('COMMIT');
    return result;
  } catch (err) {
    await c.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    c.release();
  }
}

/** Raw SQL entry: one journal entry and its postings, no module checks. Returns the entry id. */
async function rawEntry(
  c: pg.PoolClient,
  postings: Posting[],
  reversesEntryId: string | null = null,
): Promise<string> {
  const entry = await c.query<{ id: string }>(
    'INSERT INTO journal_entries (reverses_entry_id) VALUES ($1) RETURNING id',
    [reversesEntryId],
  );
  const entryId = entry.rows[0]!.id;
  for (const p of postings) {
    await c.query('INSERT INTO postings (entry_id, account_id, amount) VALUES ($1, $2, $3)', [
      entryId,
      p.accountId,
      p.amount.toString(),
    ]);
  }
  return entryId;
}

/** Independent check: the sum of postings on one account, computed in SQL. */
async function rawSum(accountId: string): Promise<bigint> {
  const res = await pool.query<{ s: string }>(
    'SELECT COALESCE(SUM(amount), 0)::text AS s FROM postings WHERE account_id = $1',
    [accountId],
  );
  return BigInt(res.rows[0]!.s);
}

async function newUser(): Promise<string> {
  // accounts.owner_id references users (0002_auth.sql), so the owner exists first.
  const owner = await pool.query<{ id: string }>('INSERT INTO users (handle) VALUES ($1) RETURNING id', [
    `u${randomUUID().replaceAll('-', '').slice(0, 20)}`,
  ]);
  return createUserAccount(pool, owner.rows[0]!.id);
}

/** Top-up: funding account to a user, in its own transaction. */
async function fund(userId: string, amount: bigint): Promise<void> {
  const funding = await getFundingAccountId(pool);
  await inTx((c) => transferEntry(c, funding, userId, amount));
}

async function transfer(from: string, to: string, amount: bigint): Promise<void> {
  await inTx((c) => transferEntry(c, from, to, amount));
}

async function countRows(): Promise<{ entries: string; postings: string }> {
  const res = await pool.query<{ entries: string; postings: string }>(
    'SELECT (SELECT count(*) FROM journal_entries)::text AS entries, (SELECT count(*) FROM postings)::text AS postings',
  );
  return res.rows[0]!;
}

/** Seeded PRNG (mulberry32): the property test is deterministic. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('ledger', () => {
  it('AC-LED-02 the database refuses an unbalanced entry at commit (check_violation)', async () => {
    const a = await newUser();
    const funding = await getFundingAccountId(pool);
    await expect(
      inTx((c) =>
        rawEntry(c, [
          { accountId: funding, amount: -500n },
          { accountId: a, amount: 300n },
        ]),
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('AC-LED-02 the database refuses an entry with one posting at commit (check_violation)', async () => {
    const a = await newUser();
    await expect(inTx((c) => rawEntry(c, [{ accountId: a, amount: 300n }]))).rejects.toMatchObject({
      code: '23514',
    });
  });

  it('AC-LED-02 the database refuses an entry with zero postings at commit (check_violation)', async () => {
    await expect(inTx((c) => rawEntry(c, []))).rejects.toMatchObject({ code: '23514' });
  });

  it('AC-LED-02 the database accepts a balanced raw entry', async () => {
    const a = await newUser();
    const funding = await getFundingAccountId(pool);
    await inTx((c) =>
      rawEntry(c, [
        { accountId: funding, amount: -500n },
        { accountId: a, amount: 500n },
      ]),
    );
    expect(await getBalance(pool, a)).toBe(500n);
  });

  it('AC-LED-02 the module refuses unbalanced, too few and invalid postings before writing anything', async () => {
    const a = await newUser();
    const b = await newUser();
    const before = await countRows();

    await expect(
      inTx((c) =>
        postEntry(c, [
          { accountId: a, amount: -5n },
          { accountId: b, amount: 3n },
        ]),
      ),
    ).rejects.toMatchObject({ code: 'unbalanced' });
    await expect(inTx((c) => postEntry(c, [{ accountId: a, amount: 5n }]))).rejects.toMatchObject({
      code: 'too_few_postings',
    });
    await expect(inTx((c) => postEntry(c, []))).rejects.toMatchObject({ code: 'too_few_postings' });
    await expect(
      inTx((c) =>
        postEntry(c, [
          { accountId: a, amount: 0n },
          { accountId: b, amount: 0n },
        ]),
      ),
    ).rejects.toMatchObject({ code: 'invalid_amount' });
    await expect(
      inTx((c) =>
        postEntry(c, [
          { accountId: a, amount: -(2n ** 63n) - 1n },
          { accountId: b, amount: 2n ** 63n + 1n },
        ]),
      ),
    ).rejects.toMatchObject({ code: 'invalid_amount' });
    await expect(
      inTx((c) =>
        postEntry(c, [
          { accountId: a, amount: 2n ** 63n },
          { accountId: b, amount: -(2n ** 63n) },
        ]),
      ),
    ).rejects.toMatchObject({ code: 'invalid_amount' });
    await expect(
      inTx((c) =>
        postEntry(c, [
          { accountId: a, amount: 5 as unknown as bigint },
          { accountId: b, amount: -5n },
        ]),
      ),
    ).rejects.toMatchObject({ code: 'invalid_amount' });

    expect(await countRows()).toEqual(before);
  });

  it('AC-LED-03 a balance equals the sum of postings on the account', async () => {
    const a = await newUser();
    const b = await newUser();
    await fund(a, 100n);
    await transfer(a, b, 40n);

    expect(await getBalance(pool, a)).toBe(60n);
    expect(await getBalance(pool, b)).toBe(40n);
    expect(await getBalance(pool, a)).toBe(await rawSum(a));
    expect(await getBalance(pool, b)).toBe(await rawSum(b));
  });

  it('AC-LED-03 random transfers keep every balance equal to the raw SUM and the total at zero', async () => {
    const rand = mulberry32(4812779);
    const users: string[] = [];
    for (let i = 0; i < 6; i++) users.push(await newUser());
    const funding = await getFundingAccountId(pool);

    const total = await pool.query<{ s: string }>('SELECT COALESCE(SUM(amount), 0)::text AS s FROM postings');
    const globalBefore = BigInt(total.rows[0]!.s);
    let toppedUp = 0n;
    let accepted = 0;
    let rejected = 0;

    for (let op = 0; op < 200; op++) {
      try {
        if (rand() < 0.2) {
          const amount = BigInt(1 + Math.floor(rand() * 5000));
          const to = users[Math.floor(rand() * users.length)]!;
          await inTx((c) => transferEntry(c, funding, to, amount));
          toppedUp += amount;
        } else {
          const i = Math.floor(rand() * users.length);
          const j = (i + 1 + Math.floor(rand() * (users.length - 1))) % users.length;
          const amount = BigInt(1 + Math.floor(rand() * 3000));
          await inTx((c) => transferEntry(c, users[i]!, users[j]!, amount));
        }
        accepted++;
      } catch (err) {
        if (err instanceof LedgerError && err.code === 'insufficient_funds') {
          rejected++;
          continue;
        }
        throw err;
      }
    }
    expect(accepted).toBeGreaterThan(0);
    expect(rejected).toBeGreaterThan(0);

    let userTotal = 0n;
    for (const id of users) {
      const balance = await getBalance(pool, id);
      expect(balance).toBe(await rawSum(id));
      expect(balance).toBeGreaterThanOrEqual(0n);
      userTotal += balance;
    }
    expect(await getBalance(pool, funding)).toBe(await rawSum(funding));
    // Money in = top-ups; every transfer only moves it between accounts.
    expect(userTotal).toBe(toppedUp);
    // Every entry is balanced, so the whole journal sums to zero (other tests may add balanced entries too).
    const globalAfter = await pool.query<{ s: string }>('SELECT COALESCE(SUM(amount), 0)::text AS s FROM postings');
    expect(BigInt(globalAfter.rows[0]!.s)).toBe(globalBefore);
  });

  it('AC-LED-04 UPDATE, DELETE and TRUNCATE on journal_entries and postings are refused', async () => {
    const a = await newUser();
    await fund(a, 100n);
    const entry = await pool.query<{ id: string }>(
      'SELECT e.id FROM journal_entries e JOIN postings p ON p.entry_id = e.id WHERE p.account_id = $1 LIMIT 1',
      [a],
    );
    const entryId = entry.rows[0]!.id;

    await expect(
      pool.query('UPDATE journal_entries SET memo = $2 WHERE id = $1', [entryId, 'changed']),
    ).rejects.toMatchObject({ code: '23001' });
    await expect(pool.query('DELETE FROM journal_entries WHERE id = $1', [entryId])).rejects.toMatchObject({
      code: '23001',
    });
    await expect(pool.query('UPDATE postings SET amount = amount WHERE entry_id = $1', [entryId])).rejects.toMatchObject(
      { code: '23001' },
    );
    await expect(pool.query('DELETE FROM postings WHERE entry_id = $1', [entryId])).rejects.toMatchObject({
      code: '23001',
    });
    await expect(pool.query('TRUNCATE postings')).rejects.toMatchObject({ code: '23001' });
    await expect(pool.query('TRUNCATE journal_entries CASCADE')).rejects.toMatchObject({ code: '23001' });

    expect(await getBalance(pool, a)).toBe(100n);
  });

  it('AC-LED-04 a reversal is a new entry that references the original and returns balances to the start', async () => {
    const a = await newUser();
    const b = await newUser();
    await fund(a, 100n);
    const original = await inTx((c) => transferEntry(c, a, b, 30n, { memo: 'rent' }));

    const reversal = await inTx((c) => reverseEntry(c, original.entryId));

    expect(reversal.entryId).not.toBe(original.entryId);
    const ref = await pool.query<{ reverses_entry_id: string; memo: string | null }>(
      'SELECT reverses_entry_id, memo FROM journal_entries WHERE id = $1',
      [reversal.entryId],
    );
    expect(ref.rows[0]!.reverses_entry_id).toBe(original.entryId);
    const negated = await pool.query<{ account_id: string; amount: string }>(
      'SELECT account_id, amount::text AS amount FROM postings WHERE entry_id = $1',
      [reversal.entryId],
    );
    const byAccount = Object.fromEntries(negated.rows.map((r) => [r.account_id, r.amount]));
    expect(byAccount).toEqual({ [a]: '30', [b]: '-30' });

    expect(await getBalance(pool, a)).toBe(100n);
    expect(await getBalance(pool, b)).toBe(0n);
  });

  it('AC-LED-04 a second reversal is refused, the database refuses a duplicate reversal, and a reversal of a reversal is refused', async () => {
    const a = await newUser();
    const b = await newUser();
    await fund(a, 100n);
    const original = await inTx((c) => transferEntry(c, a, b, 30n));
    const reversal = await inTx((c) => reverseEntry(c, original.entryId));

    await expect(inTx((c) => reverseEntry(c, original.entryId))).rejects.toMatchObject({
      code: 'already_reversed',
    });
    await expect(
      inTx((c) =>
        c.query('INSERT INTO journal_entries (reverses_entry_id) VALUES ($1)', [original.entryId]),
      ),
    ).rejects.toMatchObject({ code: '23505' });
    await expect(inTx((c) => reverseEntry(c, reversal.entryId))).rejects.toMatchObject({
      code: 'cannot_reverse_reversal',
    });
    await expect(inTx((c) => reverseEntry(c, randomUUID()))).rejects.toMatchObject({ code: 'not_found' });

    expect(await getBalance(pool, a)).toBe(100n);
    expect(await getBalance(pool, b)).toBe(0n);
  });

  it('AC-LED-05 an overdraw is rejected by the module and writes nothing', async () => {
    const a = await newUser();
    const b = await newUser();
    await fund(a, 50n);
    const before = await countRows();

    await expect(inTx((c) => transferEntry(c, a, b, 60n))).rejects.toMatchObject({
      code: 'insufficient_funds',
    });

    expect(await countRows()).toEqual(before);
    expect(await getBalance(pool, a)).toBe(50n);
    expect(await getBalance(pool, b)).toBe(0n);
  });

  it('AC-LED-05 a transfer that leaves the sender at exactly zero is allowed', async () => {
    const a = await newUser();
    const b = await newUser();
    await fund(a, 100n);
    await transfer(a, b, 100n);

    expect(await getBalance(pool, a)).toBe(0n);
    expect(await getBalance(pool, b)).toBe(100n);
  });

  it('AC-LED-05 a raw SQL overdraw of a user account is refused at commit, and the funding account may go negative', async () => {
    const a = await newUser();
    const b = await newUser();
    await fund(a, 50n);
    const funding = await getFundingAccountId(pool);
    const fundingBefore = await getBalance(pool, funding);

    await expect(
      inTx((c) =>
        rawEntry(c, [
          { accountId: a, amount: -80n },
          { accountId: b, amount: 80n },
        ]),
      ),
    ).rejects.toMatchObject({ code: '23514' });
    expect(await getBalance(pool, a)).toBe(50n);

    await inTx((c) =>
      rawEntry(c, [
        { accountId: funding, amount: -1000n },
        { accountId: b, amount: 1000n },
      ]),
    );
    expect(await getBalance(pool, funding)).toBe(fundingBefore - 1000n);
  });

  it('AC-LED-05 two parallel transfers of 80 from an account holding 100: exactly one succeeds, balance 20', async () => {
    const a = await newUser();
    const b = await newUser();
    const c = await newUser();
    await fund(a, 100n);

    const results = await Promise.allSettled([transfer(a, b, 80n), transfer(a, c, 80n)]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toMatchObject({ code: 'insufficient_funds' });
    expect(await getBalance(pool, a)).toBe(20n);
    expect(await rawSum(a)).toBe(20n);
  });

  it('AC-LED-05 two parallel raw SQL overdraws of 80 from an account holding 100: the database serialises them, balance never negative', async () => {
    const a = await newUser();
    const b = await newUser();
    const c = await newUser();
    await fund(a, 100n);

    const results = await Promise.allSettled([
      inTx((client) =>
        rawEntry(client, [
          { accountId: a, amount: -80n },
          { accountId: b, amount: 80n },
        ]),
      ),
      inTx((client) =>
        rawEntry(client, [
          { accountId: a, amount: -80n },
          { accountId: c, amount: 80n },
        ]),
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled').length;
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(rejected.length).toBeGreaterThanOrEqual(1);
    for (const r of rejected) expect(['23514', '40P01']).toContain((r.reason as { code?: string }).code);
    const balance = await getBalance(pool, a);
    expect(balance).toBe(100n - 80n * BigInt(fulfilled));
    expect(balance).toBeGreaterThanOrEqual(0n);
  });

  it('AC-LED-03 amounts above 2^53 round trip through getBalance exactly', async () => {
    const a = await newUser();
    const b = await newUser();
    const big = 2n ** 62n + 3n;
    const max = 2n ** 63n - 1n;
    await fund(a, big);
    await fund(b, max);

    expect(await getBalance(pool, a)).toBe(big);
    expect(await getBalance(pool, b)).toBe(max);
    expect(await getBalance(pool, a)).toBe(await rawSum(a));
    await transfer(b, a, 2n ** 53n + 1n);
    expect(await getBalance(pool, a)).toBe(big + 2n ** 53n + 1n);
    expect(await getBalance(pool, b)).toBe(max - (2n ** 53n + 1n));
  });
});
