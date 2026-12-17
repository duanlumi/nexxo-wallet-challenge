// nexxo-fp: f953b602
// POST /api/transfers through the real app on the shared test database (AC-TRF-01..04, AC-LED-01, AC-LED-05,
// AC-TOP-04, AC-AUTH-01/02, AC-AUD-01). Users are signed up and funded through the real routes (api/test/helpers).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  balanceOf,
  fund,
  signUpUser,
  startWallet,
  transfer,
  type TestUser,
  type TestWallet,
} from './helpers/wallet.ts';

let w: TestWallet;

beforeAll(async () => {
  w = await startWallet(inject('databaseUrl'));
});

afterAll(async () => {
  await w.close();
});

function newKey(): string {
  return randomUUID();
}

async function countOf(sql: string, params: unknown[]): Promise<number> {
  const r = await w.pool.query<{ n: string }>(sql, params);
  return Number(r.rows[0]!.n);
}

/** Number of postings on one account (every posting ever written to it). */
function postingsOn(accountId: string): Promise<number> {
  return countOf('SELECT count(*)::text AS n FROM postings WHERE account_id = $1', [accountId]);
}

/** Postings of one account that belong to journal entries with the transfer memo. */
function transferPostingsOn(accountId: string): Promise<number> {
  return countOf(
    `SELECT count(*)::text AS n FROM postings p JOIN journal_entries e ON e.id = p.entry_id
      WHERE p.account_id = $1 AND e.memo = 'transfer'`,
    [accountId],
  );
}

function idempotencyRowsOf(userId: string, key?: string): Promise<number> {
  if (key === undefined) {
    return countOf('SELECT count(*)::text AS n FROM idempotency_keys WHERE user_id = $1', [userId]);
  }
  return countOf('SELECT count(*)::text AS n FROM idempotency_keys WHERE user_id = $1 AND key = $2', [userId, key]);
}

function transferAuditRowsOf(actorUserId: string): Promise<number> {
  return countOf("SELECT count(*)::text AS n FROM audit_log WHERE actor_user_id = $1 AND kind = 'transfer'", [
    actorUserId,
  ]);
}

interface Snapshot {
  sender: bigint;
  recipient: bigint;
  senderPostings: number;
  recipientPostings: number;
}

async function snapshot(sender: TestUser, recipient: TestUser): Promise<Snapshot> {
  return {
    sender: await balanceOf(w, sender.accountId),
    recipient: await balanceOf(w, recipient.accountId),
    senderPostings: await postingsOn(sender.accountId),
    recipientPostings: await postingsOn(recipient.accountId),
  };
}

describe('transfers', () => {
  it('AC-TRF-01 happy path returns 201 with entryId, to and a digit-string amount; balances move by exactly the amount', async () => {
    const alice = await signUpUser(w);
    const bob = await signUpUser(w);
    await fund(w, alice, 1000);
    const before = await snapshot(alice, bob);

    const res = await transfer(w, { cookie: alice.cookie, key: newKey(), body: { to: bob.handle, amount: '300' } });

    expect(res.statusCode).toBe(201);
    expect(res.headers['idempotent-replay']).toBeUndefined();
    const body = res.json();
    expect(body).toEqual({ entryId: expect.any(String), to: bob.handle, amount: '300' });
    expect(body.entryId).toMatch(/^[0-9a-f-]{36}$/);
    expect(/^[0-9]+$/.test(body.amount)).toBe(true);

    const after = await balanceOf(w, alice.accountId);
    const received = await balanceOf(w, bob.accountId);
    expect(after - before.sender).toBe(-300n);
    expect(received - before.recipient).toBe(300n);
  });

  it('AC-TRF-05 a missing Idempotency-Key returns 422 and writes nothing', async () => {
    const alice = await signUpUser(w);
    const bob = await signUpUser(w);
    await fund(w, alice, 1000);
    const before = await snapshot(alice, bob);
    const idemBefore = await idempotencyRowsOf(alice.userId);

    const res = await transfer(w, { cookie: alice.cookie, key: null, body: { to: bob.handle, amount: '100' } });

    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe('invalid_idempotency_key');
    expect(await snapshot(alice, bob)).toEqual(before);
    expect(await idempotencyRowsOf(alice.userId)).toBe(idemBefore);
  });

  it('AC-TRF-05 an invalid Idempotency-Key (empty, 129 characters, bad characters) returns 422 and writes nothing', async () => {
    const alice = await signUpUser(w);
    const bob = await signUpUser(w);
    await fund(w, alice, 1000);
    const before = await snapshot(alice, bob);
    const idemBefore = await idempotencyRowsOf(alice.userId);

    for (const bad of ['', 'a'.repeat(129), 'bad key!']) {
      const res = await transfer(w, { cookie: alice.cookie, key: bad, body: { to: bob.handle, amount: '100' } });
      expect(res.statusCode, JSON.stringify(bad)).toBe(422);
      expect(res.json().error, JSON.stringify(bad)).toBe('invalid_idempotency_key');
    }
    expect(await snapshot(alice, bob)).toEqual(before);
    expect(await idempotencyRowsOf(alice.userId)).toBe(idemBefore);
  });

  it('AC-TRF-01 same key and same body replays the first result, moves money once and writes one entry', async () => {
    const alice = await signUpUser(w);
    const bob = await signUpUser(w);
    await fund(w, alice, 1000);
    const key = newKey();
    const body = { to: bob.handle, amount: '250' };

    const first = await transfer(w, { cookie: alice.cookie, key, body });
    const aliceAfterFirst = await balanceOf(w, alice.accountId);
    const second = await transfer(w, { cookie: alice.cookie, key, body });

    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(first.statusCode);
    expect(second.headers['idempotent-replay']).toBe('true');
    expect(second.body).toBe(first.body);
    expect(await balanceOf(w, alice.accountId)).toBe(aliceAfterFirst);
    expect(aliceAfterFirst).toBe(750n);
    expect(await balanceOf(w, bob.accountId)).toBe(250n);
    expect(await transferPostingsOn(alice.accountId)).toBe(1);
  });

  it('AC-TRF-01 same key with a different amount returns 409 and moves nothing', async () => {
    const alice = await signUpUser(w);
    const bob = await signUpUser(w);
    await fund(w, alice, 1000);
    const key = newKey();
    expect((await transfer(w, { cookie: alice.cookie, key, body: { to: bob.handle, amount: '100' } })).statusCode).toBe(201);
    const before = await snapshot(alice, bob);

    const res = await transfer(w, { cookie: alice.cookie, key, body: { to: bob.handle, amount: '200' } });

    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('idempotency_key_reused');
    expect(await snapshot(alice, bob)).toEqual(before);
    expect(await transferPostingsOn(alice.accountId)).toBe(1);
  });

  it('AC-TRF-01 same key with a different recipient returns 409 and moves nothing', async () => {
    const alice = await signUpUser(w);
    const bob = await signUpUser(w);
    const carol = await signUpUser(w);
    await fund(w, alice, 1000);
    const key = newKey();
    expect((await transfer(w, { cookie: alice.cookie, key, body: { to: bob.handle, amount: '100' } })).statusCode).toBe(201);
    const bobBefore = await balanceOf(w, bob.accountId);
    const carolBefore = await balanceOf(w, carol.accountId);
    const aliceBefore = await balanceOf(w, alice.accountId);

    const res = await transfer(w, { cookie: alice.cookie, key, body: { to: carol.handle, amount: '100' } });

    expect(res.statusCode).toBe(409);
    expect(await balanceOf(w, alice.accountId)).toBe(aliceBefore);
    expect(await balanceOf(w, bob.accountId)).toBe(bobBefore);
    expect(await balanceOf(w, carol.accountId)).toBe(carolBefore);
  });

  it('AC-TRF-05 the same key used by a different user is independent and returns 201', async () => {
    const alice = await signUpUser(w);
    const dave = await signUpUser(w);
    const bob = await signUpUser(w);
    await fund(w, alice, 1000);
    await fund(w, dave, 1000);
    const key = newKey();
    const body = { to: bob.handle, amount: '150' };

    const fromAlice = await transfer(w, { cookie: alice.cookie, key, body });
    const fromDave = await transfer(w, { cookie: dave.cookie, key, body });

    expect(fromAlice.statusCode).toBe(201);
    expect(fromDave.statusCode).toBe(201);
    expect(fromDave.headers['idempotent-replay']).toBeUndefined();
    expect(await balanceOf(w, alice.accountId)).toBe(850n);
    expect(await balanceOf(w, dave.accountId)).toBe(850n);
    expect(await balanceOf(w, bob.accountId)).toBe(300n);
  });

  it('AC-TRF-01 six concurrent retries with one key all return 201 with the identical body and move money once', async () => {
    const alice = await signUpUser(w);
    const bob = await signUpUser(w);
    await fund(w, alice, 1000);
    const key = newKey();
    const body = { to: bob.handle, amount: '200' };

    const results = await Promise.all(
      Array.from({ length: 6 }, () => transfer(w, { cookie: alice.cookie, key, body })),
    );

    expect(results.map((r) => r.statusCode)).toEqual([201, 201, 201, 201, 201, 201]);
    const bodies = new Set(results.map((r) => r.body));
    expect(bodies.size).toBe(1);
    expect(results.filter((r) => r.headers['idempotent-replay'] === 'true')).toHaveLength(5);
    expect(await balanceOf(w, alice.accountId)).toBe(800n);
    expect(await balanceOf(w, bob.accountId)).toBe(200n);
    expect(await transferPostingsOn(alice.accountId)).toBe(1);
  });

  it('AC-TRF-02 ten concurrent transfers from 1000 cents never overdraw: exactly 3 succeed, 7 fail with insufficient_funds', async () => {
    const alice = await signUpUser(w);
    const bob = await signUpUser(w);
    await fund(w, alice, 1000);

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        transfer(w, { cookie: alice.cookie, key: newKey(), body: { to: bob.handle, amount: '300' } }),
      ),
    );

    const ok = results.filter((r) => r.statusCode === 201);
    const rejected = results.filter((r) => r.statusCode === 422);
    expect(ok).toHaveLength(3);
    expect(rejected).toHaveLength(7);
    for (const r of rejected) expect(r.json().error).toBe('insufficient_funds');

    expect(await balanceOf(w, alice.accountId)).toBe(100n);
    expect(await balanceOf(w, bob.accountId)).toBe(900n);
    // Conservation: the postings of the two accounts sum to the 1000 cents funded, and the postings of the whole
    // database sum to zero because every journal entry is balanced.
    const pair = await w.pool.query<{ s: string }>(
      'SELECT coalesce(sum(amount), 0)::text AS s FROM postings WHERE account_id = ANY($1)',
      [[alice.accountId, bob.accountId]],
    );
    expect(BigInt(pair.rows[0]!.s)).toBe(1000n);
    const total = await w.pool.query<{ s: string }>('SELECT coalesce(sum(amount), 0)::text AS s FROM postings');
    expect(BigInt(total.rows[0]!.s)).toBe(0n);
  });

  it('AC-TRF-02 crossing transfers A to B and B to A in parallel all finish without 500 and keep the total', async () => {
    const a = await signUpUser(w);
    const b = await signUpUser(w);
    await fund(w, a, 1000);
    await fund(w, b, 1000);
    const startTotal = (await balanceOf(w, a.accountId)) + (await balanceOf(w, b.accountId));

    const sends = [];
    for (let i = 0; i < 5; i++) {
      sends.push(transfer(w, { cookie: a.cookie, key: newKey(), body: { to: b.handle, amount: '100' } }));
      sends.push(transfer(w, { cookie: b.cookie, key: newKey(), body: { to: a.handle, amount: '100' } }));
    }
    const results = await Promise.all(sends);

    expect(results).toHaveLength(10);
    expect(results.filter((r) => r.statusCode === 500)).toEqual([]);
    expect(results.map((r) => r.statusCode).every((s) => s === 201)).toBe(true);
    const endTotal = (await balanceOf(w, a.accountId)) + (await balanceOf(w, b.accountId));
    expect(endTotal).toBe(startTotal);
    expect(endTotal).toBe(2000n);
  });

  it('AC-LED-01 amounts that are not plain digit strings, zero, negative or too big return 422 and write nothing', async () => {
    const alice = await signUpUser(w);
    const bob = await signUpUser(w);
    await fund(w, alice, 1000);
    const before = await snapshot(alice, bob);
    const idemBefore = await idempotencyRowsOf(alice.userId);
    const bad: unknown[] = ['10.5', '1e3', '-5', '0', '', ' 5', '+5', 5, null, undefined, '9223372036854775808'];

    for (const amount of bad) {
      const res = await transfer(w, { cookie: alice.cookie, key: newKey(), body: { to: bob.handle, amount } });
      expect(res.statusCode, JSON.stringify({ amount })).toBe(422);
      expect(res.json().error, JSON.stringify({ amount })).toBe('invalid_amount');
    }
    const missing = await transfer(w, { cookie: alice.cookie, key: newKey(), body: { to: bob.handle } });
    expect(missing.statusCode).toBe(422);
    expect(missing.json().error).toBe('invalid_amount');

    expect(await snapshot(alice, bob)).toEqual(before);
    expect(await idempotencyRowsOf(alice.userId)).toBe(idemBefore);
  });

  it('AC-LED-05 insufficient funds returns 422 insufficient_funds, changes nothing, and the same key succeeds after funding', async () => {
    const alice = await signUpUser(w);
    const bob = await signUpUser(w);
    await fund(w, alice, 100);
    const key = newKey();
    const body = { to: bob.handle, amount: '200' };
    const before = await snapshot(alice, bob);

    const rejected = await transfer(w, { cookie: alice.cookie, key, body });

    expect(rejected.statusCode).toBe(422);
    expect(rejected.json().error).toBe('insufficient_funds');
    expect(await snapshot(alice, bob)).toEqual(before);
    expect(await idempotencyRowsOf(alice.userId, key)).toBe(0);

    await fund(w, alice, 1000);
    const retried = await transfer(w, { cookie: alice.cookie, key, body });

    expect(retried.statusCode).toBe(201);
    expect(retried.headers['idempotent-replay']).toBeUndefined();
    expect(await balanceOf(w, alice.accountId)).toBe(900n);
    expect(await balanceOf(w, bob.accountId)).toBe(200n);
  });

  it('AC-TRF-03 a transfer to oneself returns 422 self_transfer and writes nothing', async () => {
    const alice = await signUpUser(w);
    const bob = await signUpUser(w);
    await fund(w, alice, 1000);
    const before = await snapshot(alice, bob);

    const res = await transfer(w, { cookie: alice.cookie, key: newKey(), body: { to: alice.handle, amount: '100' } });

    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe('self_transfer');
    expect(await snapshot(alice, bob)).toEqual(before);
  });

  it('AC-TRF-03 a transfer to an unknown handle returns 422 unknown_recipient and writes nothing', async () => {
    const alice = await signUpUser(w);
    const bob = await signUpUser(w);
    await fund(w, alice, 1000);
    const before = await snapshot(alice, bob);
    const idemBefore = await idempotencyRowsOf(alice.userId);

    const res = await transfer(w, {
      cookie: alice.cookie,
      key: newKey(),
      body: { to: `nobody_${randomUUID().replaceAll('-', '').slice(0, 10)}`, amount: '100' },
    });

    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe('unknown_recipient');
    expect(await snapshot(alice, bob)).toEqual(before);
    expect(await idempotencyRowsOf(alice.userId)).toBe(idemBefore);
  });

  it('AC-TRF-03 bad handle format, missing to and extra body properties return 422 and write nothing', async () => {
    const alice = await signUpUser(w);
    const bob = await signUpUser(w);
    await fund(w, alice, 1000);
    const before = await snapshot(alice, bob);
    const idemBefore = await idempotencyRowsOf(alice.userId);
    const badBodies: unknown[] = [
      { to: 'ab', amount: '100' },
      { to: 'a'.repeat(31), amount: '100' },
      { to: 'Bad-Handle', amount: '100' },
      { to: 'bad handle', amount: '100' },
      { to: 42, amount: '100' },
      { to: null, amount: '100' },
      { amount: '100' },
      { to: bob.handle, amount: '100', note: 'extra' },
      { to: bob.handle, amount: '100', from: alice.accountId },
      ['not', 'an', 'object'],
    ];

    for (const body of badBodies) {
      const res = await transfer(w, { cookie: alice.cookie, key: newKey(), body });
      expect(res.statusCode, JSON.stringify(body)).toBe(422);
    }

    expect(await snapshot(alice, bob)).toEqual(before);
    expect(await idempotencyRowsOf(alice.userId)).toBe(idemBefore);
    expect(await transferAuditRowsOf(alice.userId)).toBe(0);
  });

  it('AC-TOP-04 the funding account cannot be a recipient, and no body field selects it as sender', async () => {
    const alice = await signUpUser(w);
    const bob = await signUpUser(w);
    await fund(w, alice, 1000);
    const fundingId = (await w.pool.query<{ id: string }>("SELECT id FROM accounts WHERE kind = 'funding'")).rows[0]!.id;
    const before = await snapshot(alice, bob);
    // Other test files top up in parallel, so only transfer entries are checked here.
    const fundingInTransfers = () =>
      countOf(
        `SELECT count(*)::text AS n FROM postings p JOIN journal_entries e ON e.id = p.entry_id
          WHERE p.account_id = $1 AND e.memo = 'transfer'`,
        [fundingId],
      );

    for (const to of ['funding', 'top_up']) {
      const res = await transfer(w, { cookie: alice.cookie, key: newKey(), body: { to, amount: '100' } });
      expect(res.statusCode, to).toBe(422);
      expect(res.json().error, to).toBe('unknown_recipient');
    }
    const fromFunding = await transfer(w, {
      cookie: alice.cookie,
      key: newKey(),
      body: { from: fundingId, to: bob.handle, amount: '100' },
    });
    expect(fromFunding.statusCode).toBe(422);
    expect(fromFunding.json().error).toBe('invalid_input');

    expect(await snapshot(alice, bob)).toEqual(before);
    expect(await fundingInTransfers()).toBe(0);
  });

  it('AC-TOP-04 the funding balance always equals minus the sum of all top-up credits to users', async () => {
    const alice = await signUpUser(w);
    await fund(w, alice, 300);
    // One statement, one snapshot: every top-up entry is included or none is.
    const r = await w.pool.query<{ fund: string; users: string }>(
      `SELECT (SELECT coalesce(sum(p.amount), 0) FROM postings p JOIN accounts a ON a.id = p.account_id
                WHERE a.kind = 'funding')::text AS fund,
              (SELECT coalesce(sum(u.amount), 0) FROM postings f
                 JOIN accounts fa ON fa.id = f.account_id AND fa.kind = 'funding'
                 JOIN postings u ON u.entry_id = f.entry_id
                 JOIN accounts ua ON ua.id = u.account_id AND ua.kind = 'user'
                WHERE u.account_id <> f.account_id)::text AS users`,
    );
    const fundingBalance = BigInt(r.rows[0]!.fund);
    const userCredits = BigInt(r.rows[0]!.users);
    expect(fundingBalance).toBe(-userCredits);
    expect(fundingBalance).toBeLessThan(0n);
  });

  it('AC-AUTH-01 AC-AUTH-02 a transfer without a session returns 401 unauthorized and writes nothing', async () => {
    const bob = await signUpUser(w);
    const before = await balanceOf(w, bob.accountId);
    const beforeRows = await postingsOn(bob.accountId);
    const body = { to: bob.handle, amount: '100' };

    for (const cookie of [undefined, 'session=abc']) {
      const res = await transfer(w, { cookie, key: newKey(), body });
      expect(res.statusCode, String(cookie)).toBe(401);
      expect(res.json()).toEqual({ error: 'unauthorized', message: expect.any(String) });
    }
    expect(await balanceOf(w, bob.accountId)).toBe(before);
    expect(await postingsOn(bob.accountId)).toBe(beforeRows);
  });

  it('AC-TRF-04 a failing audit insert rolls back the whole transfer: no money, entry, key or audit row is stored', async () => {
    const carl = await signUpUser(w);
    const bob = await signUpUser(w);
    await fund(w, carl, 1000);
    const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
    const fn = `fail_audit_${suffix}`;
    const trg = `fail_audit_trg_${suffix}`;
    const key = newKey();
    const body = { to: bob.handle, amount: '300' };
    const before = await snapshot(carl, bob);

    let failed;
    await w.pool.query(`CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'forced'; END $$`);
    try {
      await w.pool.query(
        `CREATE TRIGGER ${trg} BEFORE INSERT ON audit_log FOR EACH ROW
           WHEN (NEW.actor_user_id = '${carl.userId}') EXECUTE FUNCTION ${fn}()`,
      );
      failed = await transfer(w, { cookie: carl.cookie, key, body });
    } finally {
      await w.pool.query(`DROP TRIGGER IF EXISTS ${trg} ON audit_log`);
      await w.pool.query(`DROP FUNCTION IF EXISTS ${fn}()`);
    }

    expect(failed!.statusCode).toBe(500);
    expect(await snapshot(carl, bob)).toEqual(before);
    expect(await transferPostingsOn(carl.accountId)).toBe(0);
    expect(await idempotencyRowsOf(carl.userId, key)).toBe(0);
    expect(await transferAuditRowsOf(carl.userId)).toBe(0);

    const retried = await transfer(w, { cookie: carl.cookie, key, body });
    expect(retried.statusCode).toBe(201);
    expect(retried.headers['idempotent-replay']).toBeUndefined();
    expect(await balanceOf(w, carl.accountId)).toBe(700n);
    expect(await balanceOf(w, bob.accountId)).toBe(300n);
  });

  it('AC-AUD-01 a successful transfer appends one transfer audit record; a replay and a rejected transfer append none', async () => {
    const alice = await signUpUser(w);
    const bob = await signUpUser(w);
    await fund(w, alice, 1000);
    const key = newKey();
    const body = { to: bob.handle, amount: '200' };
    expect(await transferAuditRowsOf(alice.userId)).toBe(0);

    const ok = await transfer(w, { cookie: alice.cookie, key, body });
    expect(ok.statusCode).toBe(201);
    expect(await transferAuditRowsOf(alice.userId)).toBe(1);

    const rows = await w.pool.query<{ payload: string }>(
      "SELECT payload FROM audit_log WHERE actor_user_id = $1 AND kind = 'transfer'",
      [alice.userId],
    );
    expect(rows.rows).toHaveLength(1);
    const payload = JSON.parse(rows.rows[0]!.payload) as Record<string, unknown>;
    expect(payload).toEqual({
      entryId: ok.json().entryId,
      amount: '200',
      fromUserId: alice.userId,
      toUserId: bob.userId,
    });
    expect(typeof payload.amount).toBe('string');

    const replay = await transfer(w, { cookie: alice.cookie, key, body });
    expect(replay.headers['idempotent-replay']).toBe('true');
    expect(await transferAuditRowsOf(alice.userId)).toBe(1);

    const rejected = await transfer(w, { cookie: alice.cookie, key: newKey(), body: { to: bob.handle, amount: '100000' } });
    expect(rejected.statusCode).toBe(422);
    expect(await transferAuditRowsOf(alice.userId)).toBe(1);
  });
});
