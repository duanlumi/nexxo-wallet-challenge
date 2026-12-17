<!-- nexxo-fp: 791e72e8 -->
# Agent log

## Tool and model

Claude Code / claude-opus-5-5 (main session)

## Task

Hand the web app (AC-WEB-01 to AC-WEB-05) to `lead`, review it, try it in a browser, then commit and push.

## Files changed

- web/src/components/History.tsx: a malformed history row is skipped and reported instead of crashing the screen
  (open point from lead's review)

## How I checked

- `npm run check` → exit 0 (17 test files, 306 tests, build)
- `docker compose up -d --build` → exit 0; `curl http://localhost:3000/api/health` → 200
- Built-in browser at http://localhost:3000: the signed-out screen renders; typing "Ab" shows "ab" (lower-cased)
  and "Handles need at least 3 characters" before any request; the only console error is the expected 401 from
  `GET /api/me`. The passkey prompt did not complete in the embedded browser (no authenticator there), so the
  signed-in screens were not seen in a browser; their logic is covered by unit tests only.
- `python3 scripts/fingerprint.py check --staged` → exit 0; `bash scripts/test-gates.sh` → exit 0
- `grep -rn -E 'TODO|FIXME|parseFloat|Number\(' web/src` (tests excluded) → only a comment in money.ts

## Parallel

`lead` (claude-sonnet-5-5) integrated App.tsx; three `worker`s (claude-haiku-5-5) ran at the same time on
disjoint files: pure modules, API client and passkey module, components and CSS. Logs:
agent-log/20261217-055235-web-pure-modules.md, -055248-web-api-passkey.md, -055339-web-components.md,
-055436-web-lead-integration.md.

## Where the human stepped in

None for this group.
