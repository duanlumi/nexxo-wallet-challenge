<!-- nexxo-fp: 3091e42b -->
# Evaluations

How agent-written code is checked before it is trusted. Each layer names the ACs it proves.

| Layer | What it checks | Runs |
|---|---|---|
| Gate self-tests | The fingerprint, commit, agent-log, spec-reference and static money gates block what they should (`scripts/test-gates.sh`). | CI |
| AC unit tests | One or more tests per AC, named with the AC ID. | CI, every worker brief |
| Ledger invariants | Property test: random sequences of transfers keep every entry balanced and every balance equal to the sum of its postings (AC-LED-02, AC-LED-03). | CI |
| Idempotency and concurrency | Same key retried N times moves money once; N parallel transfers from one account never overdraw it (AC-TRF-01, AC-TRF-02). | CI |
| Top-up limits | Amount bounds, the daily limit under N parallel top-ups, idempotent retries, and the funding account equal to minus all top-ups (AC-TOP-01 to 04). | CI |
| Audit chain | Tampering with any audit row is detected by verify (AC-AUD-01). | CI |
| Auth | 401/403 on every protected route, session cookie flags, rate limit (AC-AUTH-01 to 04); passkey sign-up and sign-in with a software authenticator, including wrong, reused or expired challenge, wrong origin, bad signature and replayed counter (AC-AUTH-06 to 08). | CI |
| Static money check | No `parseFloat`, `Number()`, `toFixed` or Math rounding on the money path, no `parseInt` on amounts, no amount field typed `number`, no floating-point SQL type (`scripts/check-money-float.py`, with self-tests in `scripts/test-gates.sh`). | CI |
| End to end | Sign up, top up, send, see history on the deployed app (`node evals/live-smoke.ts`, software passkey). | After each deploy |
| Manual test | A person follows the step-by-step script in `docs/testing.md` on the local or live app. | Before submitting |
| Independent review | A fresh agent reviews each merged task against its brief and ACs, without the author's reasoning. | Per task |

API tests live in `api/test/`, web tests next to their modules in `web/src/`; this folder holds cross-cutting evals
such as `live-smoke.ts`.
