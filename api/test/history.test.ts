// nexxo-fp: 87cd8eae
// AC-HIS-01, AC-AUTH-01, AC-AUTH-02, AC-LED-01, AC-LED-06: GET /api/history, driven through the real app on the
// shared test database (api/test/helpers/wallet.ts). Every user is signed up through the passkey routes.
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  balanceOf,
  history,
  signUpUser,
  startWallet,
  topUp,
  transfer,
  type TestUser,
  type TestWallet,
} from './helpers/wallet.ts';

interface Entry {
  id: string;
  entryId: string;
  direction: 'in' | 'out';
  amount: string;
  counterparty: string;
  createdAt: string;
  balanceAfter: string;
}

interface HistoryBody {
  balance: string;
  entries: Entry[];
  nextBefore: string | null;
}

const DIGITS = /^[0-9]+$/;

let w: TestWallet;

beforeAll(async () => {
  w = await startWallet(inject('databaseUrl'));
});

afterAll(async () => {
  await w.close();
});

async function sendOk(res: { statusCode: number; body: string }): Promise<void> {
  expect(res.statusCode, res.body).toBe(201);
}

async function pay(from: TestUser, to: TestUser, amount: string): Promise<void> {
  await sendOk(await transfer(w, { cookie: from.cookie, body: { to: to.handle, amount } }));
}

/** A tops up 5000, sends 1200 to B, B sends 300 back, A sends 50 to B: all sequential, so the order is known. */
async function scenario(): Promise<{ a: TestUser; b: TestUser }> {
  const a = await signUpUser(w);
  const b = await signUpUser(w);
  await sendOk(await topUp(w, { cookie: a.cookie, body: { amount: '5000' } }));
  await pay(a, b, '1200');
  await pay(b, a, '300');
  await pay(a, b, '50');
  return { a, b };
}

function asBody(res: { json(): unknown }): HistoryBody {
  return res.json() as HistoryBody;
}

describe('GET /api/history: contents', () => {
  it('AC-HIS-01 a new user sees balance 0, no entries and no next page', async () => {
    const u = await signUpUser(w);
    const res = await history(w, u.cookie);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ balance: '0', entries: [], nextBefore: null });
  });

  it('AC-HIS-01 A sees own entries newest first with direction, amount, counterparty, time and running balance', async () => {
    const { a, b } = await scenario();
    const res = await history(w, a.cookie);
    expect(res.statusCode).toBe(200);
    const body = asBody(res);

    expect(body.entries.map((e) => [e.direction, e.amount, e.counterparty, e.balanceAfter])).toEqual([
      ['out', '50', b.handle, '4050'],
      ['in', '300', b.handle, '4100'],
      ['out', '1200', b.handle, '3800'],
      ['in', '5000', 'top-up', '5000'],
    ]);
    expect(body.balance).toBe('4050');
    expect(body.nextBefore).toBeNull();

    for (const e of body.entries) {
      expect(typeof e.id).toBe('string');
      expect(e.entryId).toMatch(/^[0-9a-f-]{36}$/);
      expect(Number.isNaN(Date.parse(e.createdAt))).toBe(false);
    }
    for (let i = 1; i < body.entries.length; i++) {
      expect(Date.parse(body.entries[i - 1]!.createdAt)).toBeGreaterThanOrEqual(Date.parse(body.entries[i]!.createdAt));
    }
  });

  it('AC-HIS-01 B sees only B entries with B running balances and counterparty A', async () => {
    const { a, b } = await scenario();
    const res = await history(w, b.cookie);
    expect(res.statusCode).toBe(200);
    const body = asBody(res);

    expect(body.entries.map((e) => [e.direction, e.amount, e.counterparty, e.balanceAfter])).toEqual([
      ['in', '50', a.handle, '950'],
      ['out', '300', a.handle, '900'],
      ['in', '1200', a.handle, '1200'],
    ]);
    expect(body.balance).toBe('950');
  });

  it('AC-HIS-01 top-level balance equals the sum of postings on the account and the first entry balanceAfter', async () => {
    const { a, b } = await scenario();
    for (const u of [a, b]) {
      const body = asBody(await history(w, u.cookie));
      const sum = await balanceOf(w, u.accountId);
      expect(body.balance).toBe(sum.toString());
      expect(body.entries[0]!.balanceAfter).toBe(sum.toString());
    }
  });

  it('AC-HIS-01 a user never sees another user entries: an uninvolved user sees none of A and A sees none of C', async () => {
    const { a } = await scenario();
    const c = await signUpUser(w);

    const cBody = asBody(await history(w, c.cookie));
    expect(cBody.entries).toEqual([]);
    expect(cBody.balance).toBe('0');

    const aRes = await history(w, a.cookie);
    expect(aRes.statusCode).toBe(200);
    expect(aRes.body).not.toContain(c.handle);
    const aBody = asBody(aRes);
    const aPostings = await w.pool.query<{ e: string }>('SELECT DISTINCT entry_id::text AS e FROM postings WHERE account_id = $1', [
      a.accountId,
    ]);
    const cPostings = await w.pool.query<{ e: string }>('SELECT DISTINCT entry_id::text AS e FROM postings WHERE account_id = $1', [
      c.accountId,
    ]);
    const aEntryIds = new Set(aPostings.rows.map((r) => r.e));
    const cEntryIds = new Set(cPostings.rows.map((r) => r.e));
    expect(aBody.entries.length).toBe(4);
    for (const e of aBody.entries) {
      expect(aEntryIds.has(e.entryId)).toBe(true);
      expect(cEntryIds.has(e.entryId)).toBe(false);
    }
  });
});

describe('GET /api/history: pagination', () => {
  it('AC-HIS-01 pages of 2 cover 5 entries once each, in the same order as the unpaginated list', async () => {
    const p = await signUpUser(w);
    for (let i = 0; i < 5; i++) {
      await sendOk(await topUp(w, { cookie: p.cookie, body: { amount: '100' } }));
    }
    const full = asBody(await history(w, p.cookie));
    expect(full.entries).toHaveLength(5);
    expect(full.nextBefore).toBeNull();

    const first = asBody(await history(w, p.cookie, '?limit=2'));
    expect(first.entries).toHaveLength(2);
    expect(first.nextBefore).not.toBeNull();

    const second = asBody(await history(w, p.cookie, `?limit=2&before=${first.nextBefore}`));
    expect(second.entries).toHaveLength(2);
    expect(second.nextBefore).not.toBeNull();

    const third = asBody(await history(w, p.cookie, `?limit=2&before=${second.nextBefore}`));
    expect(third.entries).toHaveLength(1);
    expect(third.nextBefore).toBeNull();

    const paged = [...first.entries, ...second.entries, ...third.entries].map((e) => e.id);
    expect(new Set(paged).size).toBe(5);
    expect(paged).toEqual(full.entries.map((e) => e.id));
  });

  it('AC-HIS-01 limit=100 is accepted', async () => {
    const u = await signUpUser(w);
    const res = await history(w, u.cookie, '?limit=100');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ balance: '0', entries: [], nextBefore: null });
  });

  it('AC-HIS-01 invalid limit or before returns 422 invalid_input', async () => {
    const u = await signUpUser(w);
    const bad = [
      '?limit=0',
      '?limit=101',
      '?limit=abc',
      '?limit=1.5',
      '?limit=-1',
      '?before=abc',
      '?before=-1',
      '?before=1.5',
      '?limit=1&limit=2',
    ];
    for (const query of bad) {
      const res = await history(w, u.cookie, query);
      expect(res.statusCode, query).toBe(422);
      expect(res.json(), query).toMatchObject({ error: 'invalid_input' });
    }
  });
});

describe('GET /api/history: authentication and identity', () => {
  it('AC-AUTH-01 without a cookie, with a garbage cookie, or after sign-out returns 401 unauthorized', async () => {
    const u = await signUpUser(w);

    const none = await history(w, undefined);
    expect(none.statusCode).toBe(401);
    expect(none.json()).toMatchObject({ error: 'unauthorized' });

    const garbage = await history(w, 'session=not-a-real-token');
    expect(garbage.statusCode).toBe(401);
    expect(garbage.json()).toMatchObject({ error: 'unauthorized' });

    const out = await w.app.inject({ method: 'POST', url: '/api/auth/sign-out', headers: { cookie: u.cookie } });
    expect(out.statusCode).toBe(204);
    const after = await history(w, u.cookie);
    expect(after.statusCode).toBe(401);
    expect(after.json()).toMatchObject({ error: 'unauthorized' });
  });

  it('AC-AUTH-02 identity comes from the session only: userId, accountId and handle in the query are ignored', async () => {
    const { a } = await scenario();
    const c = await signUpUser(w);
    await sendOk(await topUp(w, { cookie: c.cookie, body: { amount: '700' } }));

    const own = asBody(await history(w, a.cookie));
    const spoofed = await history(
      w,
      a.cookie,
      `?userId=${c.userId}&accountId=${c.accountId}&handle=${c.handle}`,
    );
    expect(spoofed.statusCode).toBe(200);
    const body = asBody(spoofed);
    expect(body.balance).toBe(own.balance);
    expect(body.balance).toBe('4050');
    expect(body.entries.map((e) => e.id)).toEqual(own.entries.map((e) => e.id));
    expect(spoofed.body).not.toContain(c.handle);
  });
});

describe('GET /api/history: money format', () => {
  it('AC-LED-01 AC-LED-06 amount, balanceAfter and balance are digit strings and never JSON numbers', async () => {
    const { a } = await scenario();
    const res = await history(w, a.cookie);
    const raw = res.body;
    expect(raw).not.toMatch(/"(balance|amount|balanceAfter)"\s*:\s*-?[0-9]/);

    const body = JSON.parse(raw) as HistoryBody;
    expect(typeof body.balance).toBe('string');
    expect(body.balance).toMatch(DIGITS);
    expect(body.entries.length).toBeGreaterThan(0);
    for (const e of body.entries) {
      expect(typeof e.amount).toBe('string');
      expect(e.amount).toMatch(DIGITS);
      expect(typeof e.balanceAfter).toBe('string');
      expect(e.balanceAfter).toMatch(DIGITS);
    }
  });
});
