#!/usr/bin/env bash
# nexxo-fp: d5d95e3b
# check-agent-log.sh · agent-log/ is append-only and every log file is complete (AGENTS.md rule 2).
#
# Usage:
#   scripts/check-agent-log.sh --staged             # pre-commit hook
#   scripts/check-agent-log.sh --range BASE..HEAD   # CI
#
# Blocks when:
#   1. A committed log file is modified, renamed or deleted ("Never edit another agent's log file").
#   2. A new log file is not named agent-log/YYYYMMDD-HHMMSS-<short-task-name>.md (UTC).
#   3. A new log file lacks a heading for: Tool and model, Task, Files changed, How I checked.

set -uo pipefail

NAME_RE='^agent-log/[0-9]{8}-[0-9]{6}-[a-z0-9][a-z0-9-]*\.md$'
SECTIONS=("Tool and model" "Task" "Files changed" "How I checked")

case "${1:-}" in
  --staged) DIFF_ARGS=(--cached); SHOW_REV="" ;;
  --range)
    [ -n "${2:-}" ] || { echo "Usage: $0 --range BASE..HEAD" >&2; exit 64; }
    BASE="${2%%..*}"; HEAD_REF="${2##*..}"; [ -n "$HEAD_REF" ] || HEAD_REF=HEAD
    DIFF_ARGS=("$BASE" "$HEAD_REF"); SHOW_REV="$HEAD_REF" ;;
  *) echo "Usage: $0 --staged | --range BASE..HEAD" >&2; exit 64 ;;
esac

ROOT="$(git rev-parse --show-toplevel)" || exit 2
cd "$ROOT" || exit 2
FAIL=0
report() { echo "  x $*" >&2; FAIL=1; }

while IFS=$'\t' read -r status path rest; do
  [ -n "${status:-}" ] || continue
  case "$path" in agent-log/*) ;; *) continue ;; esac
  [ "$path" = "agent-log/README.md" ] || [ "$path" = "agent-log/TEMPLATE.md" ] && continue
  case "$status" in
    A)
      printf '%s\n' "$path" | grep -qE "$NAME_RE" || report "$path: name must be agent-log/YYYYMMDD-HHMMSS-<short-task-name>.md"
      body="$(git show "$SHOW_REV:$path" 2>/dev/null)"
      for s in "${SECTIONS[@]}"; do
        printf '%s\n' "$body" | grep -qE "^#+ $s\b" || report "$path: missing section '## $s'"
      done
      ;;
    *) report "$path: log files are append-only; never edit, rename or delete one (status $status)" ;;
  esac
done < <(git diff --name-status --no-renames "${DIFF_ARGS[@]}")

if [ "$FAIL" -ne 0 ]; then
  echo "[agent-log] BLOCKED. Create a new log with: bash scripts/new-agent-log.sh <short-task-name>" >&2
  exit 1
fi
exit 0
