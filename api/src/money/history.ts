// nexxo-fp: 1b7daa63
// GET /history?limit=&before=  (AC-HIS-01, AC-AUTH-01). Behind the guard; the signed-in user's entries only.
// This is the one read endpoint the web app needs: it also returns the current balance.
//   200 {balance, entries: [{id, entryId, direction: "in"|"out", amount, counterparty, createdAt, balanceAfter}],
//        nextBefore}
//   - amounts are digit strings in cents; counterparty is a handle, or "top-up" for test money
//   - newest first; `limit` 1..100 (default 50); `before` is an entry `id`, pass `nextBefore` to get the next page
//     (nextBefore is null on the last page)
//   401 no session, 422 invalid limit or before
// The account comes from the session, never from the request, so another user's data is unreachable (AC-AUTH-02).
import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify';
import type pg from 'pg';
import { getBalance } from '../ledger/ledger.ts';
import { isObject, sendError } from './common.ts';

const DIGITS = /^[0-9]{1,18}$/;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

interface Row {
  id: string;
  entry_id: string;
  amount: string;
  created_at: Date;
  balance_after: string;
  counterparty: string | null;
}

export function historyRoutes(app: FastifyInstance, pool: pg.Pool, requireAuth: preHandlerAsyncHookHandler): void {
  app.get('/history', { preHandler: requireAuth }, async (request, reply) => {
    const q = isObject(request.query) ? request.query : {};
    const limitRaw = q.limit;
    const beforeRaw = q.before;
    if (limitRaw !== undefined && (typeof limitRaw !== 'string' || !DIGITS.test(limitRaw))) {
      return sendError(reply, 422, 'invalid_input', 'limit must be a whole number from 1 to 100');
    }
    const limit = limitRaw === undefined ? DEFAULT_LIMIT : Number.parseInt(limitRaw as string, 10);
    if (limit < 1 || limit > MAX_LIMIT) return sendError(reply, 422, 'invalid_input', 'limit must be a whole number from 1 to 100');
    if (beforeRaw !== undefined && (typeof beforeRaw !== 'string' || !DIGITS.test(beforeRaw))) {
      return sendError(reply, 422, 'invalid_input', 'before must be an entry id');
    }

    const accountId = request.auth!.accountId;
    const rows = await pool.query<Row>(
      `WITH mine AS (
         SELECT p.id, p.entry_id, p.amount, p.created_at, SUM(p.amount) OVER (ORDER BY p.id) AS balance_after
           FROM postings p WHERE p.account_id = $1
       )
       SELECT m.id::text AS id, m.entry_id, m.amount::text AS amount, m.created_at,
              m.balance_after::text AS balance_after,
              CASE WHEN a.kind = 'funding' THEN 'top-up' ELSE u.handle END AS counterparty
         FROM mine m
         LEFT JOIN LATERAL (
           SELECT p2.account_id FROM postings p2
            WHERE p2.entry_id = m.entry_id AND p2.account_id <> $1 ORDER BY p2.id LIMIT 1
         ) o ON true
         LEFT JOIN accounts a ON a.id = o.account_id
         LEFT JOIN users u ON u.id = a.owner_id
        WHERE ($2::bigint IS NULL OR m.id < $2::bigint)
        ORDER BY m.id DESC
        LIMIT $3`,
      [accountId, beforeRaw ?? null, limit + 1],
    );
    const page = rows.rows.slice(0, limit);
    const entries = page.map((r) => {
      const signed = BigInt(r.amount);
      return {
        id: r.id,
        entryId: r.entry_id,
        direction: signed < 0n ? 'out' : 'in',
        amount: (signed < 0n ? -signed : signed).toString(),
        counterparty: r.counterparty,
        createdAt: r.created_at.toISOString(),
        balanceAfter: r.balance_after,
      };
    });
    return {
      balance: (await getBalance(pool, accountId)).toString(),
      entries,
      nextBefore: rows.rows.length > limit ? page[page.length - 1]!.id : null,
    };
  });
}
