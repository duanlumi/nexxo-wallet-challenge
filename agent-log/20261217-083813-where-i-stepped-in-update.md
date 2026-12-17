<!-- nexxo-fp: 518f307f -->

# Agent log

## Tool and model

Claude Code / claude-opus-5-5

## Task

Gather what the other sessions did and update the README section "Where I stepped in". Commit the static money
check and the review log that another session had left uncommitted, and deploy the latest code.

## Files changed

- README.md: "Where I stepped in" only (manual test, review choices, billing, the Fly.io 5-minute stop). Other
  uncommitted README lines (the docs/testing.md links) belong to a session still at work and are not in this commit.
- Commit 59917ff (separate): scripts/check-money-float.py, scripts/test-gates.sh, .github/workflows/gates.yml,
  evals/README.md, README.md live line and two agent logs, all written by another session. I checked and
  committed them; I did not edit them.

## How I checked

- `python3 scripts/check-money-float.py --all` → exit 0; `bash scripts/test-gates.sh` → exit 0;
  `npm run check` → exit 0 (18 files, 309 tests, build), before commit 59917ff.
- Each new README claim matched against agent-log/20261217-080817-independent-review-auth-money.md,
  agent-log/20261217-081128-static-money-check-and-live-commit.md and agent-log/20261217-082755-signin-error-placement.md.
- 5-minute stop: `fly machine status` events show start 15:10:55 and stop 15:15:56 (+07:00) with
  `requested_stop=true`. Fly.io's free-trial docs say machines in an org with no card stop after 5 minutes of
  runtime, even with autostop off.
- `fly deploy -a nexxo-wallet-challenge --ha=false` → release v3 (commit 59917ff), but the app does not start:
  `fly mpg status k1v53olkl1n08q6p` → Status `paused`; the migrate step logs "Connection terminated
  unexpectedly" and exits 1. `node evals/live-smoke.ts` → exit 1; `/api/health` → 503.
- `python3 scripts/fingerprint.py check README.md <this log>` → exit 0.

## Result

BLOCKED for the live app: the database is paused and `fly mpg` has no resume command. The account owner must
check billing (add a card) and resume the cluster in the Fly.io dashboard. Then the smoke test is run again.

## Where the human stepped in

The human tested the app in a browser and asked for this section to be brought up to date.
