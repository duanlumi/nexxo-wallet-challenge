<!-- nexxo-fp: 285dc71b -->
# Agent log

## Tool and model

Claude Code / Claude Sonnet 5.5

## Task

Build the backend of passkey authentication (AC-AUTH-01..04, 06..10): migration, sessions and guard, sign-up and
sign-in ceremonies, rate limits, tests. Lead role: split, brief one worker, write the rest, review.

## Files changed

- api/migrations/0002_auth.sql (users, passkey_credentials, auth_challenges, sessions, signin_failures, accounts FK)
- api/src/auth/session.ts, api/src/auth/challenges.ts, api/src/auth/routes.ts (new)
- api/src/server.ts, api/src/main.ts (cookie plugin, guard, auth routes, auth config)
- api/test/auth.test.ts (new); api/test/health.test.ts and api/test/ledger.test.ts (new buildApp argument; ledger
  test creates the owner user because of the new foreign key)
- Worker output reviewed and kept as written: api/test/helpers/authenticator.ts, authenticator.test.ts

## How I checked

- `npm run check` -> exit 0 (typecheck, 133 tests, build)
- `python3 scripts/fingerprint.py check` on every changed and new file -> exit 0
- Tests named by AC ID in api/test/auth.test.ts cover wrong, reused and expired challenge, wrong origin and RP ID,
  bad signature, replayed counter, taken and invalid handle, 401 without cookie, revoked and expired session,
  cookie flags, per-credential and per-IP rate limits.

## Parallel

One worker (brief: software authenticator test helper, files api/test/helpers/*) ran while I wrote the migration,
the auth module and the tests. No shared files.
