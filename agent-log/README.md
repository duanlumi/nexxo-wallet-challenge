<!-- nexxo-fp: c55fb11e -->
# agent-log

One file per finished task, written by the agent that did it (AGENTS.md rule 2).

- Create: `bash scripts/new-agent-log.sh <short-task-name> "<tool>" "<model ID>"`, for example
  `"Claude Code" "claude-haiku-5-5"`.
- Name: `YYYYMMDD-HHMMSS-<short-task-name>.md`, UTC.
- Sections: Tool and model · Task · Files changed · How I checked, plus the optional Parallel and Where the
  human stepped in.
- Append-only: `scripts/check-agent-log.sh` blocks any edit, rename or delete of a committed log, in
  the pre-commit hook and in CI.
