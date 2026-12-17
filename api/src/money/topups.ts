// nexxo-fp: 028c6083
// POST /topups {amount: "cents"}  (AC-TOP-01..04). Behind the guard; adds test money to the signed-in user.
//   201 {entryId, amount}          first execution, and the identical replay (header Idempotent-Replay: true)
//   401 no session                 409 same Idempotency-Key, different request
//   422 missing/invalid Idempotency-Key, invalid amount, amount outside 100..100000 cents ($1.00 to $1,000.00),
//       or top-ups of the current UTC day would pass 500000 cents ($5,000.00)
// One balanced entry: debit the funding account, credit the user. The user's account row is locked before today's
// top-ups are summed, so concurrent top-ups of one user are checked one after another and never exceed the limit.
// Top-ups are all serialised on the funding account row (the entry debits it); accepted at this size.
import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify';
import type pg from 'pg';
import { appendAudit } from '../audit/audit.ts';
import { AmountError, formatAmount, parsePositiveAmount } from '../ledger/amount.ts';
import { getFundingAccountId, transferEntry } from '../ledger/ledger.ts';
import { hashRequest, isObject, readIdempotencyKey, Rejection, runIdempotent, sendError } from './common.ts';

export const TOPUP_MIN = 100n;
export const TOPUP_MAX = 100_000n;
export const TOPUP_DAILY_MAX = 500_000n;

export function topupRoutes(app: FastifyInstance, pool: pg.Pool, requireAuth: preHandlerAsyncHookHandler): void {
  app.post('/topups', { preHandler: requireAuth }, async (request, reply) => {
    const auth = request.auth!;
    const key = readIdempotencyKey(request);
    if (!key) {
      return sendError(reply, 422, 'invalid_idempotency_key', 'Idempotency-Key header is required (1 to 128 characters of A-Z a-z 0-9 _ . : -)');
    }
    const body = request.body;
    if (!isObject(body) || Object.keys(body).some((k) => k !== 'amount')) {
      return sendError(reply, 422, 'invalid_input', 'body must be {"amount": digits}');
    }
    let amount: bigint;
    try {
      amount = parsePositiveAmount(body.amount);
    } catch (err) {
      if (err instanceof AmountError) return sendError(reply, 422, 'invalid_amount', err.message);
      throw err;
    }
    if (amount < TOPUP_MIN || amount > TOPUP_MAX) {
      return sendError(reply, 422, 'amount_out_of_range', `top-up must be between ${TOPUP_MIN} and ${TOPUP_MAX} cents`);
    }
    const amountText = formatAmount(amount);

    return runIdempotent(pool, reply, {
      userId: auth.userId,
      key,
      requestHash: hashRequest('POST', '/topups', JSON.stringify({ amount: String(body.amount) })),
      work: async (client) => {
        await client.query('SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE', [auth.accountId]);
        const fundingId = await getFundingAccountId(client);
        const today = await client.query<{ total: string }>(
          `SELECT COALESCE(SUM(p.amount), 0)::text AS total
             FROM postings p
             JOIN postings f ON f.entry_id = p.entry_id AND f.account_id = $2
            WHERE p.account_id = $1
              AND p.created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
          [auth.accountId, fundingId],
        );
        if (BigInt(today.rows[0]!.total) + amount > TOPUP_DAILY_MAX) {
          throw new Rejection(422, 'daily_limit_exceeded', `top-ups are limited to ${TOPUP_DAILY_MAX} cents per UTC day`);
        }
        const { entryId } = await transferEntry(client, fundingId, auth.accountId, amount, { memo: 'top-up' });
        await appendAudit(client, {
          kind: 'top_up',
          actorUserId: auth.userId,
          data: { entryId, userId: auth.userId, amount: amountText },
        });
        return { status: 201, body: { entryId, amount: amountText } };
      },
    });
  });
}
