// nexxo-fp: 62e570ea
// POST /transfers {to: handle, amount: "cents"}  (AC-TRF-01..04, AC-LED-01, AC-LED-05, AC-TOP-04). Behind the guard.
//   201 {entryId, to, amount}      first execution, and the identical replay of it (header Idempotent-Replay: true)
//   401 no session                 409 same Idempotency-Key, different request
//   422 missing/invalid Idempotency-Key, invalid body or amount (decimal point, exponent, negative, zero, too big),
//       unknown recipient, transfer to oneself, insufficient funds
// The sender is always the signed-in user's account. Recipients are addressed by handle only, and only user
// accounts can be recipients, so the funding account can be neither sender nor recipient (AC-TOP-04).
// Journal entry, postings, idempotency row and audit record commit together or not at all (AC-TRF-04).
import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify';
import type pg from 'pg';
import { appendAudit } from '../audit/audit.ts';
import { AmountError, formatAmount, parsePositiveAmount } from '../ledger/amount.ts';
import { LedgerError, transferEntry } from '../ledger/ledger.ts';
import { hashRequest, isObject, readIdempotencyKey, Rejection, runIdempotent, sendError } from './common.ts';

const HANDLE_PATTERN = /^[a-z0-9_]{3,30}$/;

export function transferRoutes(app: FastifyInstance, pool: pg.Pool, requireAuth: preHandlerAsyncHookHandler): void {
  app.post('/transfers', { preHandler: requireAuth }, async (request, reply) => {
    const auth = request.auth!;
    const key = readIdempotencyKey(request);
    if (!key) {
      return sendError(reply, 422, 'invalid_idempotency_key', 'Idempotency-Key header is required (1 to 128 characters of A-Z a-z 0-9 _ . : -)');
    }
    const body = request.body;
    if (!isObject(body) || Object.keys(body).some((k) => k !== 'to' && k !== 'amount')) {
      return sendError(reply, 422, 'invalid_input', 'body must be {"to": handle, "amount": digits}');
    }
    if (typeof body.to !== 'string' || !HANDLE_PATTERN.test(body.to)) {
      return sendError(reply, 422, 'invalid_input', 'to must be a handle of 3 to 30 characters of a-z, 0-9 and _');
    }
    let amount: bigint;
    try {
      amount = parsePositiveAmount(body.amount);
    } catch (err) {
      if (err instanceof AmountError) return sendError(reply, 422, 'invalid_amount', err.message);
      throw err;
    }
    const to = body.to;
    const amountText = formatAmount(amount);

    return runIdempotent(pool, reply, {
      userId: auth.userId,
      key,
      requestHash: hashRequest('POST', '/transfers', JSON.stringify({ to, amount: String(body.amount) })),
      work: async (client) => {
        const recipient = await client.query<{ user_id: string; account_id: string }>(
          `SELECT u.id AS user_id, a.id AS account_id
             FROM users u JOIN accounts a ON a.owner_id = u.id AND a.kind = 'user' WHERE u.handle = $1`,
          [to],
        );
        const r = recipient.rows[0];
        if (!r) throw new Rejection(422, 'unknown_recipient', 'No user with that handle');
        if (r.account_id === auth.accountId) throw new Rejection(422, 'self_transfer', 'You cannot send money to yourself');

        let entryId: string;
        try {
          ({ entryId } = await transferEntry(client, auth.accountId, r.account_id, amount, { memo: 'transfer' }));
        } catch (err) {
          if (err instanceof LedgerError && err.code === 'insufficient_funds') {
            throw new Rejection(422, 'insufficient_funds', 'Insufficient funds');
          }
          throw err;
        }
        await appendAudit(client, {
          kind: 'transfer',
          actorUserId: auth.userId,
          data: { entryId, fromUserId: auth.userId, toUserId: r.user_id, amount: amountText },
        });
        return { status: 201, body: { entryId, to, amount: amountText } };
      },
    });
  });
}
