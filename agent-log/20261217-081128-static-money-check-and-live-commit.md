<!-- nexxo-fp: 818b5cf8 -->
# Agent log

## Tool and model

Claude Code / claude-opus-5-5

## Task

Two claims in the docs did not match the repo. Fix both:

1. The "Static money check" line in `evals/README.md` said CI checked the money path for floating point, but no
   script or CI step did. Make the claim true by adding that check.
2. `README.md` said the live app ran commit `3d0117c`, but a later commit `04c4fdd` (fly.toml always-on) had been
   deployed. Find what the live app actually runs and say that.

## Files changed

- `scripts/check-money-float.py` (new): scans only the money path (`api/src/{ledger,money,audit}`, `api/migrations`,
  and the web money, history, API, types, idempotency and money-form files), outside comments and tests.
  - Blocks `parseFloat`, `.toFixed(`, `Number(` and Math rounding.
  - Blocks `parseInt` on a line that names an amount, balance or cents.
  - Blocks a field named amount, balance, cents or total that is typed `number`.
  - Blocks floating-point SQL types.
  - `Number()` in `api/src/auth/routes.ts` (failure count, signature counter) is outside the money path, so it is not
    flagged. `Number.parseInt` for the history page limit passes, because it names no amount.
- `scripts/test-gates.sh`: 10 self-tests for that check (6 must block, 4 must pass).
- `.github/workflows/gates.yml`: new step "No floating point on the money path".
- `evals/README.md`: the "Static money check" row describes what the script checks; the "Gate self-tests" row names
  it.
- `README.md`: the live line now says commit `04c4fdd`, Fly.io release v2.

## How I checked

- `python3 scripts/check-money-float.py --all` → exit 0 (20 files on the money path).
- `bash scripts/test-gates.sh` → exit 0. All 37 checks OK, including the 10 new money checks. A first run failed
  (exit 1) because one self-test left a bad file behind for the next one. Each money test now starts from a clean
  `api/` folder.
- `python3 scripts/fingerprint.py check` on the changed files → exit 0; `bash scripts/check-repo-hygiene.sh --all` → exit 0.
- Live commit: `fly releases --image` shows v2 (deployed about 15 minutes before this check) as the latest.
  `fly machines list --json` shows its machine with `autostop: false` and restart policy `always`, which is the
  `fly.toml` of `04c4fdd`. App code has not changed since `3d0117c`. Only `fly.toml` and docs changed after it.
- CI not run yet: nothing is committed.

## Open issue found (not fixed)

The live machine still stops about 5 minutes after each start, even with auto-stop off. `fly machine status` events:
start 14:56:08, stop 15:01:08 with `exit_code=0, requested_stop=true`. The proxy starts it again on the next request.
The first `/api/health` after a stop took 5.7 s and returned 200. Something requests the stop, so the restart policy
does not apply. The always-on fix in `04c4fdd` does not hold. The cause is not known yet.

## Where the human stepped in

The user had asked for review only, with no code and no commits. Through a side chat they then asked for the line 15
and README fixes. The side chat recommended adding the check rather than rewording the claim, and this task followed
that recommendation.
