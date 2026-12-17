<!-- nexxo-fp: 7aec5a21 -->
# 0001 · Agent process and gates

- Status: Accepted
- Date: 2026-12-14

## Context

The test asks for most code to be written by AI agents running in parallel, under three rules (fingerprint, agent-log,
commit line), and judges how their output is checked. Rules that only live in a prompt get skipped under parallel load.

## Decision

- Rules live in `AGENTS.md`; `CLAUDE.md` points to it.
- Each rule has a gate that runs in three places: a Claude Code hook while the agent works (`scripts/claude-guard.sh`),
  a git hook at commit (`.githooks/`), and CI on every push (`.github/workflows/gates.yml`). The gates have their own
  tests (`scripts/test-gates.sh`).
- Behaviour is spec-first: ACs in `docs/spec.md`, tests named by AC ID, app commits list the ACs they cover.
- Roles: the main session orchestrates and commits; `lead` writes briefs and reviews; `worker` executes one brief.
  Parallel briefs own disjoint files.

## Consequences

- An agent that forgets a fingerprint gets told at once by the hook, not at review time.
- Committed agent-log files cannot be edited, by agents or by people, without the gate failing.
- Some overhead per task (brief, log), accepted because the test grades the process.

## Alternatives

- Prompt-only rules: cheaper, but no evidence they were followed.
- One agent sequentially: simpler, but the test asks for parallel agents.
