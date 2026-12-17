#!/usr/bin/env bash
# nexxo-fp: e7163c0a
# check-commit-msg.sh · Conventional Commits subject + "Agent: <tool> / <model>" last line (AGENTS.md rule 3).
#
# Usage:
#   scripts/check-commit-msg.sh <message-file>          # commit-msg hook
#   scripts/check-commit-msg.sh --range BASE..HEAD     # CI: every commit in the range
#
# Rules: subject "type(scope)!: description", type from the list below, subject at most 100 characters;
# the last non-empty line is "Agent: <tool> / <model>". Merge commits made by git ("Merge ...") are exempt.

set -uo pipefail

TYPES='feat|fix|docs|chore|refactor|test|build|ci|perf|style|revert'
MAX=100
AGENT_RE='^Agent: [^/[:space:]][^/]* / [^/[:space:]][^/]*$'

check_msg() { # $1 = full message, $2 = label
  local msg="$1" label="$2" subject last n
  # Drop comment lines git adds in the editor, then take the subject.
  msg="$(printf '%s\n' "$msg" | grep -v '^#' || true)"
  subject="$(printf '%s\n' "$msg" | sed -n '/[^[:space:]]/{p;q;}')"
  case "$subject" in "Merge "*) return 0 ;; esac
  if ! printf '%s' "$subject" | grep -qE "^($TYPES)(\([a-z0-9._/-]+\))?!?: [^[:space:]].*"; then
    echo "[commit-msg] BLOCKED ($label): subject is not a Conventional Commit: '$subject'" >&2
    echo "  Example: feat(ledger): post balanced journal entries" >&2
    return 1
  fi
  # Count Unicode characters, independent of locale.
  n="$(printf '%s' "$subject" | python3 -c 'import sys; print(len(sys.stdin.buffer.read().decode("utf-8", "replace")))')"
  if [ "$n" -gt "$MAX" ]; then
    echo "[commit-msg] BLOCKED ($label): subject is $n characters (max $MAX)." >&2
    return 1
  fi
  last="$(printf '%s\n' "$msg" | sed '/^[[:space:]]*$/d' | tail -1 | sed 's/[[:space:]]*$//')"
  if ! printf '%s' "$last" | grep -qE "$AGENT_RE"; then
    echo "[commit-msg] BLOCKED ($label): the last line must be 'Agent: <tool> / <model>' (found '$last')." >&2
    return 1
  fi
  return 0
}

case "${1:-}" in
  --range)
    RANGE="${2:-}"; [ -n "$RANGE" ] || { echo "Usage: $0 --range BASE..HEAD" >&2; exit 64; }
    EMPTY="$(git hash-object -t tree /dev/null)"
    # First push in CI: base is the empty tree, so check every commit reachable from HEAD.
    [ "${RANGE%%..*}" = "$EMPTY" ] && { RANGE="${RANGE##*..}"; [ -n "$RANGE" ] || RANGE=HEAD; }
    rc=0
    for sha in $(git rev-list --no-merges "$RANGE"); do
      check_msg "$(git log -1 --format=%B "$sha")" "${sha:0:8}" || rc=1
    done
    exit "$rc"
    ;;
  ""|-h|--help) echo "Usage: $0 <message-file> | --range BASE..HEAD" >&2; exit 64 ;;
  *) check_msg "$(cat "$1")" "message" ;;
esac
