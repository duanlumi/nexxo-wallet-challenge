// nexxo-fp: 3a2de754
// Ledger module (AC-LED-02..05): balanced double-entry postings, balances and reversing entries.
// The caller owns BEGIN and COMMIT; this module never begins or commits a transaction. Amounts are signed
// minor units (cents) as bigint; BIGINT columns come back as strings and are converted with BigInt, never Number.
import type pg from 'pg';

export type LedgerErrorCode =
  | 'unbalanced'
  | 'too_few_postings'
  | 'invalid_amount'
  | 'same_account'
  | 'insufficient_funds'
  | 'not_found'
  | 'already_reversed'
  | 'cannot_reverse_reversal';

export class LedgerError extends Error {
  readonly code: LedgerErrorCode;

  constructor(code: LedgerErrorCode, message: string) {
    super(message);
    this.name = 'LedgerError';
    this.code = code;
  }
}

/** One line of a journal entry. Negative amounts debit the account, positive amounts credit it. */
export interface Posting {
  accountId: string;
  amount: bigint;
}

export interface EntryOptions {
  memo?: string;
  reversesEntryId?: string;
}

type Db = pg.Pool | pg.PoolClient;

const MIN_BIGINT = -(2n ** 63n);
const MAX_BIGINT = 2n ** 63n - 1n;

function validatePostings(postings: Posting[]): void {
  if (postings.length < 2) {
    throw new LedgerError('too_few_postings', 'a journal entry needs at least two postings');
  }
  let sum = 0n;
  for (const p of postings) {
    if (typeof p.amount !== 'bigint' || p.amount === 0n || p.amount < MIN_BIGINT || p.amount > MAX_BIGINT) {
      throw new LedgerError('invalid_amount', 'posting amounts must be non-zero bigint values within BIGINT');
    }
    sum += p.amount;
  }
  if (sum !== 0n) {
    throw new LedgerError('unbalanced', `postings sum to ${sum}, must sum to 0`);
  }
}

/** Locks the account row and returns its kind, or null when the account does not exist. */
async function lockAccount(client: pg.PoolClient, accountId: string): Promise<string | null> {
  const res = await client.query<{ kind: string }>('SELECT kind FROM accounts WHERE id = $1 FOR UPDATE', [accountId]);
  return res.rows.length === 0 ? null : res.rows[0]!.kind;
}

/** Locks the original entry and refuses it when it is itself a reversal or already has a reversal. */
async function assertReversible(client: pg.PoolClient, entryId: string): Promise<void> {
  const original = await client.query<{ reverses_entry_id: string | null }>(
    'SELECT reverses_entry_id FROM journal_entries WHERE id = $1 FOR UPDATE',
    [entryId],
  );
  if (original.rows.length === 0) {
    throw new LedgerError('not_found', `journal entry ${entryId} does not exist`);
  }
  if (original.rows[0]!.reverses_entry_id !== null) {
    throw new LedgerError('cannot_reverse_reversal', `journal entry ${entryId} is a reversal and cannot be reversed`);
  }
  const reversal = await client.query('SELECT 1 FROM journal_entries WHERE reverses_entry_id = $1', [entryId]);
  if (reversal.rows.length > 0) {
    throw new LedgerError('already_reversed', `journal entry ${entryId} is already reversed`);
  }
}

/**
 * Posts one balanced journal entry. Validates first, then locks every touched account in id order, refuses a
 * user account that would go below zero (AC-LED-05), and only then writes the entry and its postings.
 */
export async function postEntry(
  client: pg.PoolClient,
  postings: Posting[],
  opts: EntryOptions = {},
): Promise<{ entryId: string }> {
  validatePostings(postings);
  if (opts.reversesEntryId !== undefined) {
    await assertReversible(client, opts.reversesEntryId);
  }

  const netByAccount = new Map<string, bigint>();
  for (const p of postings) {
    netByAccount.set(p.accountId, (netByAccount.get(p.accountId) ?? 0n) + p.amount);
  }
  // Every touched account is locked in id order, the same order for all writers, so crossing transfers cannot
  // deadlock with the commit-time balance trigger (which locks credited accounts too).
  for (const accountId of [...netByAccount.keys()].sort()) {
    const kind = await lockAccount(client, accountId);
    if (kind !== 'user') continue; // the funding account is exempt; an unknown account fails on the foreign key
    const change = netByAccount.get(accountId) ?? 0n;
    if (change < 0n) {
      const balance = await getBalance(client, accountId);
      if (balance + change < 0n) {
        throw new LedgerError('insufficient_funds', `account ${accountId} holds ${balance}, cannot debit ${-change}`);
      }
    }
  }

  const entry = await client.query<{ id: string }>(
    'INSERT INTO journal_entries (reverses_entry_id, memo) VALUES ($1, $2) RETURNING id',
    [opts.reversesEntryId ?? null, opts.memo ?? null],
  );
  const entryId = entry.rows[0]!.id;
  for (const p of postings) {
    await client.query('INSERT INTO postings (entry_id, account_id, amount) VALUES ($1, $2, $3)', [
      entryId,
      p.accountId,
      p.amount.toString(),
    ]);
  }
  return { entryId };
}

/** Moves a positive amount from one account to another as one balanced entry. */
export async function transferEntry(
  client: pg.PoolClient,
  fromAccountId: string,
  toAccountId: string,
  amount: bigint,
  opts: EntryOptions = {},
): Promise<{ entryId: string }> {
  if (typeof amount !== 'bigint' || amount <= 0n) {
    throw new LedgerError('invalid_amount', 'transfer amount must be a positive bigint');
  }
  if (fromAccountId === toAccountId) {
    throw new LedgerError('same_account', 'cannot transfer to the same account');
  }
  return postEntry(
    client,
    [
      { accountId: fromAccountId, amount: -amount },
      { accountId: toAccountId, amount },
    ],
    opts,
  );
}

/** Balance of an account: the sum of its postings (AC-LED-03). */
export async function getBalance(db: Db, accountId: string): Promise<bigint> {
  const res = await db.query<{ balance: string }>(
    'SELECT COALESCE(SUM(amount), 0)::text AS balance FROM postings WHERE account_id = $1',
    [accountId],
  );
  return BigInt(res.rows[0]!.balance);
}

/** Posts a new entry with the negated postings of an original entry (AC-LED-04). */
export async function reverseEntry(
  client: pg.PoolClient,
  entryId: string,
  opts: { memo?: string } = {},
): Promise<{ entryId: string }> {
  await assertReversible(client, entryId);
  const original = await client.query<{ account_id: string; amount: string }>(
    'SELECT account_id, amount::text AS amount FROM postings WHERE entry_id = $1 ORDER BY id',
    [entryId],
  );
  const negated: Posting[] = original.rows.map((r) => ({ accountId: r.account_id, amount: -BigInt(r.amount) }));
  return postEntry(client, negated, { memo: opts.memo ?? `reversal of ${entryId}`, reversesEntryId: entryId });
}

/** The seeded funding account that top-ups debit. */
export async function getFundingAccountId(db: Db): Promise<string> {
  const res = await db.query<{ id: string }>("SELECT id FROM accounts WHERE kind = 'funding'");
  if (res.rows.length === 0) {
    throw new LedgerError('not_found', 'no funding account exists');
  }
  return res.rows[0]!.id;
}

/** Creates a user account owned by ownerId. */
export async function createUserAccount(db: Db, ownerId: string): Promise<string> {
  const res = await db.query<{ id: string }>("INSERT INTO accounts (kind, owner_id) VALUES ('user', $1) RETURNING id", [
    ownerId,
  ]);
  return res.rows[0]!.id;
}
