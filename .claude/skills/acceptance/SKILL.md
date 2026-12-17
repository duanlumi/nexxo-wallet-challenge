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
2. Test accounts: create new ones whose email or handle starts with `qa-<UTC YYYYMMDDHHMM>-`, so they are easy to
   tell from reviewers' accounts. Generate the credentials; never use a real password of yours.
3. Run each scenario, and record observed result against the AC:

   | Scenario | ACs |
   |---|---|
   | Sign up, sign out, sign in again | AC-AUTH-02, AC-AUTH-03, AC-AUTH-05 |
   | Protected pages and API calls without a session → 401; another user's resource → 403/404 | AC-AUTH-01 |
   | Repeated wrong sign-ins are rate limited | AC-AUTH-04 |
   | Top up from the funding account; balance shows the exact amount | AC-LED-01, AC-LED-03 |
   | Send to a second test account; both balances and both histories update | AC-LED-02, AC-HIS-01 |
   | Replay the same send with the same idempotency key → one transfer | AC-TRF-01 |
   | Send more than the balance, to yourself, to an unknown user, a decimal or negative amount → rejected, nothing moves | AC-LED-01, AC-LED-05, AC-TRF-03 |
   | Audit verify passes; after the run, history shows no update or delete of past entries | AC-AUD-01, AC-LED-04 |

   Add a row for every AC added since this table was written; an AC with no scenario is reported as not covered.
4. Report coverage as a ratio (for example 14/16 ACs passed, 1 failed, 1 not testable here) and name each failed or
   untested AC with the reason. Mark only what you observed.
5. Failures: do not fix inside this pass. Record them, then hand each to `lead` as a bug with the AC ID.
6. Finish with the `agent-log` skill; the log holds the table of results. Never put test passwords or session
   cookies in it.
