<!-- nexxo-fp: 862f1d4f -->
# Agent log

## Tool and model

Claude Code / claude-opus-5-5 (main session). The review itself ran in a fresh general-purpose subagent, same model.

## Task

Run the independent review that `evals/README.md` lists ("a fresh agent reviews … without the author's reasoning")
for the code `lead` wrote itself and nobody else reviewed: auth (migration, auth module, routes) and money
(migration, ledger, idempotency, transfers, top-ups, history, audit). Also fix the out-of-date last line of
`evals/README.md`. No code changes in this task.

The reviewer was told not to read `agent-log/`, `docs/agents/`, `.claude/` or commit messages, and to judge only
`api/migrations/`, `api/src/{auth,ledger,money,audit,routes}`, `api/src/server.ts`, `api/src/config.ts` and
`api/test/` against `docs/spec.md` and `docs/adr/`. Read-only.

## Files changed

- `evals/README.md`: the last line now says where tests live (`api/test/`, `web/src/`) and that `evals/` holds
  cross-cutting evals such as `live-smoke.ts`.
- `agent-log/20261217-080817-independent-review-auth-money.md` (this file).

## Result

No critical findings. Per AC: every AC-LED, AC-TOP, AC-TRF, AC-HIS and AC-AUTH criterion PASS, except
AC-AUD-01 PARTIAL and AC-AUTH-04 PARTIAL (AC-AUTH-05 and AC-AUTH-08 are superseded).

Important (confirmed by the main session reading the code):

- I1, AC-AUD-01: `verifyChain` (`api/src/audit/audit.ts`) reads `audit_log` and `audit_head` in two separate
  queries. An append that commits between them makes verify report a broken chain that is not broken. Fix: both
  reads in one REPEATABLE READ transaction, or read the head first and verify up to its sequence.
- I2: `api/src/server.ts` sets no error handler, so Fastify's default handler returns `error.message` on 500, for
  example a raw PostgreSQL connection or trigger message. Not covered by an AC.

Minor:

- AC-AUD-01 scope: sign-out, and failed sign-ins with an unknown credential, bad or expired challenge or 429, append
  no audit record. The spec says "every sign-in event".
- M1, AC-AUTH-04: the per-passkey failure limit counts before verifying and records after, so parallel attempts can
  pass the count together (bounded by the per-IP limit).
- M2, AC-AUTH-04: the per-IP limiter is in memory per process (already listed in the README under "with more time").
- M3, AC-HIS-01: `/history` reads entries and balance in different snapshots; under concurrent writes the top-level
  balance can differ from the newest `balanceAfter`.
- M4, AC-LED-04 in spirit: a later transaction can add a balanced +x/−x pair to an existing entry; the app role
  owns the tables and could disable the triggers; the audit chain is unkeyed. All need direct database access.
- M5, AC-TRF-01: the idempotency hash uses the raw amount string, so `"0300"` and `"300"` with one key get 409.
- M6: sign-in challenges are not bound to the browser that asked for them (acceptable under WebAuthn).

Test gaps the reviewer named: verify under concurrent appends; audit of sign-out and rejected sign-ins; per-IP limit
only tested on `/auth/sign-in/options`; leading-zero amounts; the body of a 500.

None of the findings is fixed in this task: the user asked for review only. Fixes need new or changed ACs first
(spec-first rule).

## How I checked

- Reviewer: `npm test` → exit 0 (17 files, 306 tests), against the local PostgreSQL already running.
- Main session read `api/src/audit/audit.ts` (`verifyChain`), searched `api/src` for `setErrorHandler` (none),
  read the sign-out route in `api/src/auth/routes.ts` and the request hashes in `api/src/money/transfers.ts` and
  `api/src/money/topups.ts`: I1, I2, M5 and the sign-out audit gap are as reported.
- `python3 scripts/fingerprint.py check evals/README.md` → exit 0.

## Parallel

One subagent (the reviewer) ran alone, read-only. A side chat forked from this session relayed the user's choice to
run this review and the `evals/README.md` fix.

## Where the human stepped in

The user asked for a review of what is still missing against the Nexxo test, with no code and no commits, and then
chose to run this independent review rather than drop the claim from `evals/README.md`.
