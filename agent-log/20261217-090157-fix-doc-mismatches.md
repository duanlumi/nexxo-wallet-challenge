<!-- nexxo-fp: d88d8b95 -->
# Agent log

## Tool and model

Claude Code / claude-opus-5-5

## Task

Fix the documentation mismatches found in agent-log/20261217-085000-repo-consistency-review.md and
agent-log/20261217-085811-repo-consistency-recheck.md, commit and push, then check whether the project is ready
to close. No app code changes.

## Files changed

- docs/spec.md: status line "draft" → "implemented" (no AC row changed).
- evals/README.md: Auth row names AC-AUTH-06, 07, 09 to 12 (08 is superseded); "Independent review" says it ran
  once, and a "Lead review" row covers the per-task review.
- docs/adr/0002-stack-typescript-fastify-react-postgres.md: new follow-up section on locks in account id order and
  trigger-enforced append-only (the Decision text is not rewritten).
- docs/agents/brief-template.md: example input points at ADR 0004 instead of a file that does not exist.
- .claude/skills/acceptance/SKILL.md: `qa_` handle prefix, passkey wording, scenario table covers every AC that is
  not superseded (AC-AUTH-05 removed).
- .claude/skills/deploy/SKILL.md: D-1 is recorded in ADR 0002; the only secret is `DATABASE_URL`.
- .claude/skills/spec-update/SKILL.md: area list includes OPS, TOP, WEB.
- .claude/skills/agent-log/SKILL.md, agent-log/README.md, AGENTS.md (candidate section): log with the exact model
  ID; `new-agent-log.sh` usage shows the optional tool and model arguments.
- README.md: D-3 money decision listed; per-account rate limit wording matches AC-AUTH-04.
- Committed with this change: the two review logs above (written earlier by this session, not edited since).

Not fixed, on purpose: agent-log/20261214-092506-scaffold-process-and-gates.md and ADR 0001 carry the date
2026-12-14 while the first commit is 2026-12-17. Both are append-only, and only the human knows when that work was
done. Model names in older logs vary for the same reason.

## How I checked

- `python3 scripts/fingerprint.py check <changed files>` → exit 0.
- `bash scripts/test-gates.sh` → exit 0; `bash scripts/check-repo-hygiene.sh --all` → exit 0;
  `python3 scripts/check-money-float.py --all` → exit 0.
- `npm run check` → exit 0 (18 test files, 309 tests, build).
- Claims in the new ADR follow-up checked against api/src/ledger/ledger.ts (sorted account locks),
  api/src/money/topups.ts (user account lock), the migrations (triggers and REVOKE) and
  agent-log/20261217-052723-ledger-lead.md (deadlock fix).

## Where the human stepped in

The human asked first for a review with no auto-commit, then to fix everything, commit and push.
