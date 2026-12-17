<!-- nexxo-fp: b6a1e6a4 -->

# Agent log

## Tool and model

Claude Code / claude-opus-5-5

## Task

Write the README section "Where I stepped in" for the human, from the "Where the human stepped in" notes in the
agent logs and the decisions made in this session.

## Files changed

- README.md

## How I checked

- Each claim matched against its agent-log entry (scaffold, agent-routing, port-skills, settle-stack-and-sign-in,
  topup-acceptance-criteria, command-allowlist, ledger-lead, money-review-and-commit, deploy-fly).
- `python3 scripts/fingerprint.py check README.md <this log>` → exit 0
- `bash scripts/test-gates.sh` → exit 0

## Where the human stepped in

The human asked for this section to be drafted; the human reviews it before submission.
