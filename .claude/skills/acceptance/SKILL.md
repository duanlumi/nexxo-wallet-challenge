---
# nexxo-fp: 24d0b1bd
name: acceptance
description: Run the end-to-end acceptance pass of the wallet against a running app (local or the deployed URL): sign up, sign in, top up, send, see history, and the error paths, mapped to AC IDs in docs/spec.md. Use before calling a feature done, after every deploy, and before submitting the test.
---

# Acceptance pass

The automated tests prove each AC in isolation; this pass proves the app works end to end, the way a reviewer will
use it. Rules: `AGENTS.md`; expected results come from the AC text in `docs/spec.md`, never from the code.

## Steps

1. Target: the local app started with the one command in `README.md` ("Run it"), or the live URL in `README.md`.
   Use only this app; never sign in to other services.
2. Test accounts: create new ones whose handle starts with `qa_<UTC YYYYMMDDHHMM>_` (handles allow only `a-z`,
   `0-9` and `_`, AC-AUTH-06), so they are easy to tell from reviewers' accounts. Sign up with a throw-away passkey
   (Chrome's virtual authenticator, `docs/testing.md` section 3, or the software passkey in `evals/live-smoke.ts`);
   never use a passkey or account of your own.
3. Run each scenario, and record observed result against the AC. `docs/testing.md` has the step-by-step script:

   | Scenario | ACs |
   |---|---|
   | `/api/health` returns 200 `{"status":"ok"}`; the app started after `npm run migrate` (or the container start) | AC-OPS-01, AC-OPS-02 |
   | Invalid handle refused in the form; handle lower-cased as typed; sign up creates the wallet with $0.00 | AC-WEB-01, AC-AUTH-06, AC-AUTH-09, AC-WEB-02 |
   | Same handle again → 409, nothing created | AC-AUTH-06 |
   | Sign out, then sign in with a passkey without typing a handle; the old cookie gets 401 on `GET /me` | AC-AUTH-02, AC-AUTH-03, AC-AUTH-07, AC-AUTH-10 |
   | Protected API calls without a session → 401; another user's resource → 403/404 | AC-AUTH-01 |
   | Repeated sign-ins are rate limited, and the error shows under the sign-in button only | AC-AUTH-04, AC-AUTH-12, AC-WEB-06 |
   | Top up `10.50`; balance shows `$10.50`; history shows "Top-up" | AC-TOP-01, AC-LED-01, AC-LED-03, AC-LED-06, AC-WEB-03, AC-WEB-05 |
   | Top up below $1.00, above $1,000.00, and past $5,000.00 in one UTC day → rejected, nothing moves | AC-TOP-02, AC-TOP-03 |
   | Replay a top-up with the same `Idempotency-Key` → one top-up, `Idempotent-Replay: true` | AC-TOP-01, AC-TRF-05, AC-WEB-04 |
   | Send to a second test account; both balances and both histories update, newest first | AC-LED-02, AC-TRF-04, AC-HIS-01 |
   | Replay the same send with the same idempotency key → one transfer | AC-TRF-01 |
   | Send more than the balance, to yourself, to an unknown user, a decimal or negative amount → rejected, nothing moves | AC-LED-01, AC-LED-05, AC-TRF-03 |
   | Audit verify passes; after the run, history shows no update or delete of past entries | AC-AUD-01, AC-LED-04 |

   Not testable from outside the app, proved by `api/test/` only: AC-TRF-02 (concurrency), AC-TOP-04 (funding
   account), AC-AUTH-11 (signature counter).
   Add a row for every AC added since this table was written; an AC with no scenario is reported as not covered.
4. Report coverage as a ratio (for example 14/16 ACs passed, 1 failed, 1 not testable here) and name each failed or
   untested AC with the reason. Mark only what you observed.
5. Failures: do not fix inside this pass. Record them, then hand each to `lead` as a bug with the AC ID.
6. Finish with the `agent-log` skill; the log holds the table of results. Never put session cookies or passkey
   material in it.
