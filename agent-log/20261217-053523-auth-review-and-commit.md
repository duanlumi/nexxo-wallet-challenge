<!-- nexxo-fp: 7114dbff -->
# Agent log

## Tool and model

Claude Code / claude-opus-5-5 (main session)

## Task

Add AC-AUTH-09 and AC-AUTH-10 to the spec, hand the passkey auth group to `lead`, review it, settle its open
counter question, then commit and push.

## Files changed

- docs/spec.md: AC-AUTH-09, AC-AUTH-10; AC-AUTH-08 superseded by AC-AUTH-11 (counter rule as in WebAuthn: when
  either counter is non-zero the new one must be greater; two zero counters are accepted)
- api/test/auth.test.ts: the counter test renamed to AC-AUTH-11, with a counter-0 replay case and a new
  "always reports counter 0" case

## How I checked

- Read api/src/auth/session.ts, the header and ceremony paths of api/src/auth/routes.ts. Sessions store only
  SHA-256 of a 256-bit token; identity comes only from the session; challenges are consumed before verifying.
- `npm run check` → exit 0 (6 test files, 134 tests, build)
- `python3 scripts/fingerprint.py check --staged` → exit 0; `bash scripts/test-gates.sh` → exit 0
- `grep -rn -E "TODO|FIXME|parseFloat" api/src/auth api/migrations/0002_auth.sql` → no output

## Parallel

`lead` (claude-sonnet-5-5) wrote the migration, auth module and tests; one `worker` (claude-haiku-5-5) wrote the
software-authenticator test helper at the same time on disjoint files. Logs:
agent-log/20261217-053412-passkey-auth-lead.md, agent-log/20261217-053218-authenticator-test-helper.md.

## Where the human stepped in

None for this group.

## Follow-ups noted

- Per-IP rate limit uses `request.ip`; behind the Fly.io proxy it needs `trustProxy` (deploy group).
- Per-credential lockout can be triggered by someone who knows a credential ID (README trade-offs).
