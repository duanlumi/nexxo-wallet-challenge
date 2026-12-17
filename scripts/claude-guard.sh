#!/usr/bin/env bash
# nexxo-fp: c7c5ca42
# claude-guard.sh · Claude Code hooks that enforce AGENTS.md rules 1 and 2 while agents work.
#
# Usage: called by Claude Code through .claude/settings.json; reads the hook JSON on stdin.
#   bash scripts/claude-guard.sh pre    # PreToolUse  (Edit|Write|MultiEdit|NotebookEdit)
#   bash scripts/claude-guard.sh post   # PostToolUse (Edit|Write|MultiEdit|NotebookEdit)
#   Try by hand: echo '{"tool_input":{"file_path":"src/a.ts"}}' | CLAUDE_PROJECT_DIR=$PWD bash scripts/claude-guard.sh post
#
# pre:  blocks (exit 2) editing a log file in agent-log/ that is already committed: "Never edit another
#       agent's log file". New, uncommitted logs stay writable until commit.
# post: blocks (exit 2, message goes back to the agent) when the file just written lacks the right
#       nexxo-fp line, and tells the agent the exact line to add.

set -uo pipefail

PHASE="${1:-}"
INPUT="$(cat)"

FILE="$(printf '%s' "$INPUT" | python3 -c '
import json, sys
try:
    d = json.load(sys.stdin).get("tool_input") or {}
    print(d.get("file_path") or d.get("notebook_path") or "")
except Exception:
    print("")
')"
[ -n "$FILE" ] || exit 0

ROOT="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}"
ROOT="${ROOT%/}"
case "$FILE" in /*) ;; *) FILE="$ROOT/$FILE" ;; esac
case "$FILE" in "$ROOT"/*) REL="${FILE#"$ROOT"/}" ;; *) exit 0 ;; esac

case "$PHASE" in
  pre)
    case "$REL" in
      agent-log/README.md|agent-log/TEMPLATE.md) exit 0 ;;
      agent-log/*)
        if git -C "$ROOT" cat-file -e "HEAD:$REL" 2>/dev/null; then
          echo "[claude-guard] BLOCKED editing '$REL': committed log files are append-only (AGENTS.md rule 2). Create a new log: bash scripts/new-agent-log.sh <short-task-name>" >&2
          exit 2
        fi
        ;;
    esac
    exit 0
    ;;
  post)
    [ -f "$FILE" ] || exit 0
    if ! out="$(cd "$ROOT" && python3 scripts/fingerprint.py check "$REL" 2>&1)"; then
      echo "[claude-guard] $REL is missing its fingerprint (AGENTS.md rule 1):" >&2
      printf '%s\n' "$out" >&2
      echo "Fix it now: python3 scripts/fingerprint.py fix $REL" >&2
      exit 2
    fi
    exit 0
    ;;
  *) echo "Usage: $0 pre|post  (hook JSON on stdin)" >&2; exit 64 ;;
esac
