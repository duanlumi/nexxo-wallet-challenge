<!-- nexxo-fp: e81bd137 -->
# Agent log

## Tool and model

Claude Code / claude-opus-5-5 (main session)

## Task

Bring the README up to date with the finished app: status, how money is handled, and the authentication
trade-offs found while building (rate limits, credential-ID lockout, what to add with more time).

## Files changed

- README.md

## How I checked

- Each statement checked against the code it describes: api/migrations/0001_ledger.sql, api/src/money/common.ts,
  api/src/auth/routes.ts, api/src/audit/verify.ts, api/test/proxy.test.ts.
- `python3 scripts/fingerprint.py check README.md` → exit 0; `bash scripts/test-gates.sh` → exit 0

## Parallel

None; one agent.

## Where the human stepped in

None. "Where I stepped in" is left for the human to write.
