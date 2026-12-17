<!-- nexxo-fp: 4f074179 -->
# Agent log

## Tool and model

Claude Code / claude-opus-5-5

## Task

Fix the signed-out screen so a sign-in error (for example a 429 from the per-IP limit) shows under the
"Sign in with a passkey" button instead of under the sign-up button. Found during the local manual test.

## Files changed

- docs/spec.md (new AC-WEB-06; AC-WEB-01 unchanged)
- web/src/components/SignedOut.tsx (separate sign-up and sign-in error state; markup split into `SignedOutView`)
- web/src/components/SignedOut.test.ts (new, AC-WEB-06)

## How I checked

- `npx vitest run web/src/components/SignedOut.test.ts` before the fix → 3 failed (test first)
- `npx vitest run web/src/components/SignedOut.test.ts` after the fix → 3 passed
- `npm run check` → exit 0 (typecheck, 18 files / 309 tests, build)
- `bash scripts/test-gates.sh` → exit 0
- `python3 scripts/fingerprint.py check` on the changed files → exit 0
- Not checked in a browser after the fix; the test renders the view with `react-dom/server`.

## Parallel

None. A side session ran the manual test and reported the finding.

## Where the human stepped in

The human ran the manual test, which surfaced the misplaced error, and chose to fix it now.
