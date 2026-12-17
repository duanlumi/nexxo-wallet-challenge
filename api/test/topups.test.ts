// nexxo-fp: 3b34aa03
// AC-TOP-01..04, AC-AUTH-01, AC-AUTH-02, AC-AUD-01, AC-LED-01: POST /api/topups through the real app (startWallet)
// with real passkey sessions (api/test/helpers/wallet.ts). Money is checked in the database (postings, audit_log),
// not only in the response.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { balanceOf, signUpUser, startWallet, topUp, transfer, type TestUser, type TestWallet } from './helpers/wallet.ts';

let w: TestWallet;

beforeAll(async () => {
  w = await startWallet(inject('databaseUrl'));
});

afterAll(async () => {
  await w.close();
});

function key(): string {
  return randomUUID();
}

function bal(u: TestUser): Promise<bigint> {
  return balanceOf(w, u.accountId);
}

function topUpAs(u: TestUser, amount: string, k: string | null = key()) {
  return topUp(w, { cookie: u.cookie, key: k, body: { amount } });
}

async function fundingAccountId(): Promise<string> {
  const res = await w.pool.query<{ id: string }>("SELECT id FROM accounts WHERE kind = 'funding'");
  return res.rows[0]!.id;
}

/** Rows a rejected or replayed request must not change: the user's postings, audit rows and idempotency keys. */
async function userWrites(u: TestUser): Promise<string> {
  const res = await w.pool.query(
    `SELECT (SELECT count(*) FROM postings WHERE account_id = $1)::text AS postings,
            (SELECT count(*) FROM audit_log WHERE actor_user_id = $2)::text AS audit,
            (SELECT count(*) FROM idempotency_keys WHERE user_id = $2)::text AS keys`,
    [u.accountId, u.userId],
  );
  return JSON.stringify(res.rows[0]);
}

/** The top_up audit records of one actor, parsed from their stored payload text. */
async function topUpAudit(u: TestUser): Promise<Record<string, unknown>[]> {
  const res = await w.pool.query<{ payload: string }>(
    "SELECT payload FROM audit_log WHERE actor_user_id = $1 AND kind = 'top_up' ORDER BY seq",
    [u.userId],
  );
  return res.rows.map((r) => JSON.parse(r.payload) as Record<string, unknown>);
}

describe('POST /api/topups: entry, idempotency and audit', () => {
  it('AC-TOP-01 happy path: 201 with entryId and digit-string amount; balance rises by the amount; one balanced entry of two postings', async () => {
    const u = await signUpUser(w);
    const fundingId = await fundingAccountId();
    const res = await topUpAs(u, '100000');
    expect(res.statusCode).toBe(201);
    const body = res.json() as { entryId: string; amount: string };
    expect(Object.keys(body).sort()).toEqual(['amount', 'entryId']);
    expect(body.amount).toBe('100000');
    expect(body.entryId).toMatch(/^[0-9a-f-]{36}$/);
    expect(await bal(u)).toBe(100000n);

    const postings = await w.pool.query<{ account_id: string; kind: string; amount: string }>(
      `SELECT p.account_id, a.kind, p.amount::text AS amount
         FROM postings p JOIN accounts a ON a.id = p.account_id
        WHERE p.entry_id = $1`,
      [body.entryId],
    );
    expect(postings.rows).toHaveLength(2);
    const user = postings.rows.find((p) => p.kind === 'user')!;
    const funding = postings.rows.find((p) => p.kind === 'funding')!;
    expect(user.account_id).toBe(u.accountId);
    expect(funding.account_id).toBe(fundingId);
    expect(BigInt(user.amount)).toBe(100000n);
    expect(BigInt(funding.amount)).toBe(-100000n);
    expect(BigInt(user.amount) + BigInt(funding.amount)).toBe(0n);
  });

  it('AC-TOP-01 a missing, empty, too long or malformed Idempotency-Key is 422 and writes nothing', async () => {
    const u = await signUpUser(w);
    const before = await userWrites(u);
    for (const bad of [null, '', 'a'.repeat(129), 'bad key!']) {
      const res = await topUpAs(u, '100', bad);
      expect(res.statusCode, JSON.stringify(bad)).toBe(422);
      expect(res.json().error, JSON.stringify(bad)).toBe('invalid_idempotency_key');
    }
    expect(await userWrites(u)).toBe(before);
    expect(await bal(u)).toBe(0n);
  });

  it('AC-TOP-01 same key and same body replays the first result: same status and body, Idempotent-Replay true, money moves once', async () => {
    const u = await signUpUser(w);
    const k = key();
    const first = await topUpAs(u, '100', k);
    const second = await topUpAs(u, '100', k);
    expect(first.statusCode).toBe(201);
    expect(first.headers['idempotent-replay']).toBeUndefined();
    expect(second.statusCode).toBe(201);
    expect(second.headers['idempotent-replay']).toBe('true');
    expect(second.body).toBe(first.body);
    expect(await bal(u)).toBe(100n);
    expect(await topUpAudit(u)).toHaveLength(1);
    const entries = await w.pool.query<{ n: string }>('SELECT count(*)::text AS n FROM postings WHERE account_id = $1', [u.accountId]);
    expect(entries.rows[0]!.n).toBe('1');
  });

  it('AC-TOP-01 same key with a different amount returns 409 and moves nothing', async () => {
    const u = await signUpUser(w);
    const k = key();
    expect((await topUpAs(u, '100', k)).statusCode).toBe(201);
    const before = await userWrites(u);
    const res = await topUpAs(u, '200', k);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('idempotency_key_reused');
    expect(await bal(u)).toBe(100n);
    expect(await userWrites(u)).toBe(before);
  });

  it('AC-TOP-01 the same key used by another user is independent: both succeed with their own entries', async () => {
    const a = await signUpUser(w);
    const b = await signUpUser(w);
    const k = key();
    const ra = await topUpAs(a, '100', k);
    const rb = await topUpAs(b, '100', k);
    expect(ra.statusCode).toBe(201);
    expect(rb.statusCode).toBe(201);
    expect(rb.headers['idempotent-replay']).toBeUndefined();
    expect(rb.json().entryId).not.toBe(ra.json().entryId);
    expect(await bal(a)).toBe(100n);
    expect(await bal(b)).toBe(100n);
  });

  it('AC-TOP-01 a key first used on POST /api/transfers and then on POST /api/topups by the same user returns 409', async () => {
    const u = await signUpUser(w);
    const other = await signUpUser(w);
    expect((await topUpAs(u, '1000')).statusCode).toBe(201);
    const k = key();
    const sent = await transfer(w, { cookie: u.cookie, key: k, body: { to: other.handle, amount: '100' } });
    expect(sent.statusCode).toBe(201);
    const res = await topUpAs(u, '100', k);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('idempotency_key_reused');
    expect(await bal(u)).toBe(900n);
    expect(await bal(other)).toBe(100n);
  });

  it('AC-TOP-01 six parallel requests with one key and body all return 201 with the same body and money moves once', async () => {
    const u = await signUpUser(w);
    const k = key();
    const results = await Promise.all(Array.from({ length: 6 }, () => topUpAs(u, '100', k)));
    expect(results.map((r) => r.statusCode)).toEqual([201, 201, 201, 201, 201, 201]);
    expect(new Set(results.map((r) => r.body)).size).toBe(1);
    expect(await bal(u)).toBe(100n);
    expect(await topUpAudit(u)).toHaveLength(1);
  });
});

describe('POST /api/topups: amount rules', () => {
  it('AC-TOP-02 amounts 100 and 100000 are accepted; 99 and 100001 are 422 and write nothing', async () => {
    const cases: [string, number][] = [
      ['99', 422],
      ['100', 201],
      ['100000', 201],
      ['100001', 422],
    ];
    for (const [amount, status] of cases) {
      const u = await signUpUser(w);
      const before = await userWrites(u);
      const res = await topUpAs(u, amount);
      expect(res.statusCode, amount).toBe(status);
      if (status === 201) {
        expect(res.json().amount).toBe(amount);
        expect(await bal(u)).toBe(BigInt(amount));
      } else {
        expect(res.json().error, amount).toBe('amount_out_of_range');
        expect(await bal(u), amount).toBe(0n);
        expect(await userWrites(u), amount).toBe(before);
      }
    }
  });

  it('AC-TOP-02 AC-LED-01 decimal, exponent, signed, zero, blank, non-string, missing and extra-property bodies are 422 and write nothing', async () => {
    const u = await signUpUser(w);
    const before = await userWrites(u);
    const bodies: unknown[] = [
      { amount: '10.5' },
      { amount: '1e3' },
      { amount: '-5' },
      { amount: '0' },
      { amount: '' },
      { amount: ' 5' },
      { amount: 5 },
      { amount: null },
      {},
      { amount: '100', extra: 1 },
      undefined,
      null,
    ];
    for (const body of bodies) {
      const res = await topUp(w, { cookie: u.cookie, key: key(), body });
      expect(res.statusCode, JSON.stringify(body)).toBe(422);
    }
    expect(await userWrites(u)).toBe(before);
    expect(await bal(u)).toBe(0n);
  });
});

describe('POST /api/topups: daily limit', () => {
  it('AC-TOP-03 five top-ups of 100000 succeed; a sixth is 422 daily_limit_exceeded and writes nothing', async () => {
    const u = await signUpUser(w);
    for (let i = 0; i < 5; i++) {
      expect((await topUpAs(u, '100000')).statusCode).toBe(201);
    }
    expect(await bal(u)).toBe(500000n);
    const before = await userWrites(u);
    const res = await topUpAs(u, '100');
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe('daily_limit_exceeded');
    expect(await bal(u)).toBe(500000n);
    expect(await userWrites(u)).toBe(before);
  });

  it('AC-TOP-03 a user at 450000 can top up 50000 (exactly 500000) and then 100 is 422', async () => {
    const u = await signUpUser(w);
    for (let i = 0; i < 4; i++) {
      expect((await topUpAs(u, '100000')).statusCode).toBe(201);
    }
    expect((await topUpAs(u, '50000')).statusCode).toBe(201);
    expect(await bal(u)).toBe(450000n);
    expect((await topUpAs(u, '50000')).statusCode).toBe(201);
    expect(await bal(u)).toBe(500000n);
    const res = await topUpAs(u, '100');
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe('daily_limit_exceeded');
    expect(await bal(u)).toBe(500000n);
  });

  it('AC-TOP-03 ten parallel top-ups of 100000 give exactly five 201 and five 422 (never 500); balance is exactly 500000', async () => {
    const u = await signUpUser(w);
    const results = await Promise.all(Array.from({ length: 10 }, () => topUpAs(u, '100000')));
    const codes = results.map((r) => r.statusCode).sort((x, y) => x - y);
    expect(codes.filter((c) => c === 201)).toHaveLength(5);
    expect(codes.filter((c) => c === 422)).toHaveLength(5);
    expect(codes.filter((c) => c !== 201 && c !== 422)).toEqual([]);
    for (const r of results.filter((r) => r.statusCode === 422)) {
      expect(r.json().error).toBe('daily_limit_exceeded');
    }
    expect(await bal(u)).toBe(500000n);
  });

  it('AC-TOP-03 ten parallel top-ups of 60000 give exactly eight successes (480000)', async () => {
    const u = await signUpUser(w);
    const results = await Promise.all(Array.from({ length: 10 }, () => topUpAs(u, '60000')));
    const codes = results.map((r) => r.statusCode);
    expect(codes.filter((c) => c === 201)).toHaveLength(8);
    expect(codes.filter((c) => c === 422)).toHaveLength(2);
    expect(codes.filter((c) => c !== 201 && c !== 422)).toEqual([]);
    expect(await bal(u)).toBe(480000n);
  });

  it('AC-TOP-03 the limit is per user: another user can top up after the first has reached it', async () => {
    const a = await signUpUser(w);
    for (let i = 0; i < 5; i++) {
      expect((await topUpAs(a, '100000')).statusCode).toBe(201);
    }
    expect((await topUpAs(a, '100')).statusCode).toBe(422);
    const b = await signUpUser(w);
    expect((await topUpAs(b, '100000')).statusCode).toBe(201);
    expect(await bal(b)).toBe(100000n);
  });

  it('AC-TOP-03 money received by transfer does not count: a receiver can still top up the full 500000', async () => {
    const sender = await signUpUser(w);
    const receiver = await signUpUser(w);
    expect((await topUpAs(sender, '100000')).statusCode).toBe(201);
    const sent = await transfer(w, { cookie: sender.cookie, body: { to: receiver.handle, amount: '100000' } });
    expect(sent.statusCode).toBe(201);
    expect(await bal(receiver)).toBe(100000n);
    for (let i = 0; i < 5; i++) {
      expect((await topUpAs(receiver, '100000')).statusCode).toBe(201);
    }
    expect(await bal(receiver)).toBe(600000n);
  });
});

describe('POST /api/topups: funding account and authentication', () => {
  it('AC-TOP-04 the funding balance equals minus the user-account postings in its entries, and no user account is below zero', async () => {
    const u = await signUpUser(w);
    expect((await topUpAs(u, '2500')).statusCode).toBe(201);
    const fundingId = await fundingAccountId();
    // One statement, so both sums come from the same snapshot while other test files write to the ledger.
    const res = await w.pool.query<{ funding: string; users: string; negative: string }>(
      `SELECT (SELECT COALESCE(SUM(amount), 0) FROM postings WHERE account_id = $1)::text AS funding,
              (SELECT COALESCE(SUM(p.amount), 0)
                 FROM postings p
                 JOIN postings f ON f.entry_id = p.entry_id AND f.account_id = $1
                 JOIN accounts a ON a.id = p.account_id AND a.kind = 'user')::text AS users,
              (SELECT count(*) FROM accounts a
                WHERE a.kind = 'user'
                  AND (SELECT COALESCE(SUM(amount), 0) FROM postings WHERE account_id = a.id) < 0)::text AS negative`,
      [fundingId],
    );
    const row = res.rows[0]!;
    expect(BigInt(row.funding)).toBe(-BigInt(row.users));
    expect(BigInt(row.funding)).toBeLessThan(0n);
    expect(row.negative).toBe('0');
  });

  it('AC-TOP-04 POST /api/transfers cannot send to the funding account: 422 and nothing moves', async () => {
    const u = await signUpUser(w);
    expect((await topUpAs(u, '100')).statusCode).toBe(201);
    const before = await userWrites(u);
    const res = await transfer(w, { cookie: u.cookie, body: { to: 'funding', amount: '100' } });
    expect(res.statusCode).toBe(422);
    expect(await bal(u)).toBe(100n);
    expect(await userWrites(u)).toBe(before);
  });

  it('AC-TOP-04 no user is signed in as the funding account', async () => {
    const res = await w.pool.query<{ n: string }>(
      "SELECT count(*)::text AS n FROM users u JOIN accounts a ON a.owner_id = u.id WHERE a.kind = 'funding'",
    );
    expect(res.rows[0]!.n).toBe('0');
  });

  it('AC-AUTH-01 POST /api/topups without a session or with a forged cookie is 401 and writes no idempotency key', async () => {
    const k = key();
    const none = await topUp(w, { key: k, body: { amount: '100' } });
    expect(none.statusCode).toBe(401);
    expect(none.json().error).toBe('unauthorized');
    const forged = await topUp(w, { cookie: 'session=garbage', key: k, body: { amount: '100' } });
    expect(forged.statusCode).toBe(401);
    expect(forged.json().error).toBe('unauthorized');
    const keys = await w.pool.query<{ n: string }>('SELECT count(*)::text AS n FROM idempotency_keys WHERE key = $1', [k]);
    expect(keys.rows[0]!.n).toBe('0');
  });

  it('AC-AUTH-02 a userId in the body is refused with 422 and the other user balance is unchanged', async () => {
    const me = await signUpUser(w);
    const other = await signUpUser(w);
    expect((await topUpAs(other, '500')).statusCode).toBe(201);
    const res = await topUp(w, { cookie: me.cookie, body: { userId: other.userId, amount: '100' } });
    expect(res.statusCode).toBe(422);
    expect(await bal(other)).toBe(500n);
    expect(await bal(me)).toBe(0n);
  });
});

describe('POST /api/topups: audit', () => {
  it('AC-AUD-01 a successful top-up appends exactly one top_up record whose payload has entryId, userId and a digit-string amount', async () => {
    const u = await signUpUser(w);
    const res = await topUpAs(u, '100');
    expect(res.statusCode).toBe(201);
    const records = await topUpAudit(u);
    expect(records).toHaveLength(1);
    const payload = records[0]!;
    expect(Object.keys(payload).sort()).toEqual(['amount', 'entryId', 'userId']);
    expect(payload.entryId).toBe(res.json().entryId);
    expect(payload.userId).toBe(u.userId);
    expect(payload.amount).toBe('100');
    expect(typeof payload.amount).toBe('string');
    expect(payload.amount).toMatch(/^[0-9]+$/);
  });

  it('AC-AUD-01 a replay, a 409 and a 422 append no audit record', async () => {
    const u = await signUpUser(w);
    const k = key();
    expect((await topUpAs(u, '100', k)).statusCode).toBe(201);
    expect((await topUpAs(u, '100', k)).statusCode).toBe(201);
    expect((await topUpAs(u, '200', k)).statusCode).toBe(409);
    expect((await topUpAs(u, '99')).statusCode).toBe(422);
    expect(await topUpAudit(u)).toHaveLength(1);
  });
});
