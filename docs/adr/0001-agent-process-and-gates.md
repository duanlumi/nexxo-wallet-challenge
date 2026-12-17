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

## Follow-up 2026-12-17

Claude Code lets a subagent start subagents (default depth three below the main session; `Agent` tool, formerly
`Task`), per https://code.claude.com/docs/en/sub-agents, read 2026-12-17. So `lead` runs the `worker`s itself and
reviews them; `worker` has no `Agent` tool, which stops nesting there. Choice of agent: the table in `AGENTS.md`
("Who gets the task") plus each agent's `description`.

## Follow-up 2026-12-17 (skills)

Four skills carry the repeatable procedures: `spec-update`, `agent-log`, `acceptance`, `deploy`
(`.claude/skills/`). They are procedures, not gates: every rule they rely on stays in `AGENTS.md` and is enforced by
`scripts/`, because other agent tools do not read Claude Code skills. `lead` gets the `Skill` tool and has
`agent-log` preloaded (the `skills` field injects the full skill at startup); `worker` keeps its fixed tool list and
logs with `scripts/new-agent-log.sh`. Source: https://code.claude.com/docs/en/sub-agents and
https://code.claude.com/docs/en/skills, read 2026-12-17. Skill front matter must start on line 1, so the fingerprint
is a YAML comment on line 2, as for agent files.
