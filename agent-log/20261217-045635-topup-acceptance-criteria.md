<!-- nexxo-fp: 53376154 -->
# Agent log

## Tool and model

Claude Code / claude-opus-5-5

## Task

Write the acceptance criteria for test-money top-up, after asking the human for the currency and the limits.
No app code.

## Files changed

- docs/spec.md: new Top-up section (AC-TOP-01 to AC-TOP-04), AC-LED-06 (USD, cents), scope names USD
- docs/adr/0004-usd-and-test-money-top-up.md (new)
- README.md: scope lists USD and test-money top-up
- evals/README.md: new "Top-up limits" row

## How I checked

- `python3 scripts/fingerprint.py check docs/spec.md README.md evals/README.md docs/adr/0004-usd-and-test-money-top-up.md` → exit 0
- `grep -oE '^\| AC-[A-Z]+-[0-9]{2}' docs/spec.md | sort | uniq -d` → no output (no duplicate AC rows)
- `bash scripts/test-gates.sh` → exit 0

## Parallel

None; one agent.

## Where the human stepped in

The human chose USD (cents) and the limits: $1.00 to $1,000.00 per top-up, $5,000.00 per user per UTC day.
