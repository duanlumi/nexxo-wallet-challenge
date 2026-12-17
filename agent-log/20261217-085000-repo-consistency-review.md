<!-- nexxo-fp: 9c352357 -->
# Agent log

## Tool and model

Claude Code / claude-opus-5-5

## Task

Review the repository (not the code) for mismatches between docs, spec, ADRs, skills, agent config, scripts,
deploy config and agent logs. Report only; no fixes, no commit.

## Files changed

- agent-log/20261217-085000-repo-consistency-review.md (this file)

## How I checked

- Read README.md, docs/spec.md, docs/testing.md, docs/adr/*, docs/agents/brief-template.md, evals/README.md,
  .claude/agents/*, .claude/skills/*, package.json, Dockerfile, fly.toml, docker-compose.yml, .github/workflows/gates.yml,
  .githooks/*, agent-log/README.md, agent-log/TEMPLATE.md and the agent logs.
- `python3 scripts/fingerprint.py check --all` → exit 0; `bash scripts/test-gates.sh` → exit 0;
  `python3 scripts/check-money-float.py --all` → exit 0; `bash scripts/check-repo-hygiene.sh --all` → exit 0.
- Every non-superseded AC row in docs/spec.md has at least one test carrying its ID (grep over api/test, web/src).
- `gh run list -L 5` → last five `gates` runs on main succeeded.
- `curl https://nexxo-wallet-challenge.fly.dev/api/health` → 200 `{"status":"ok"}` (which commit is live not checked).

Main findings: README live line says commit 04c4fdd / release v2, while the last log records a failed release v3
(59917ff) and BLOCKED, and the AC-WEB-06 fix (f9c53d4) is newer than 04c4fdd; spec status still "draft";
acceptance skill uses superseded AC-AUTH-05, a `qa-` handle prefix the handle rule refuses, and email/password
wording; evals/README.md lists AC-AUTH-06 to 08 (08 superseded) and claims an independent review per task, while
one review ran; brief template points at a non-existent docs/adr/0002-money-model.md; ADR 0002 describes locking
the sender's account only and REVOKE for the app role, while the code locks both accounts in id order and
enforces append-only with triggers; the scaffold log is dated 2026-12-14, three days before the first commit.

## Where the human stepped in

The human asked for a review with no auto-commit.
