#!/usr/bin/env bash
# nexxo-fp: 3e630d59
# check-spec-refs.sh · A commit that changes app code names the acceptance criteria it covers (AGENTS.md "Spec first").
#
# Usage:
#   scripts/check-spec-refs.sh --staged --msg-file <file>   # commit-msg hook
#   scripts/check-spec-refs.sh --range BASE..HEAD           # CI: every non-merge commit in the range
#
# Blocks when a commit touches app code (APP_PATHS) and its message has no "Covers: AC-..." line, or names
# an AC ID that is not defined in docs/spec.md. Commits of type docs, ci, chore, build or style that touch
# app code still need the line: app behaviour changes only with an AC.

set -uo pipefail

APP_PATHS='^(apps|packages|src|server|web|api)/'
AC_RE='AC-[A-Z]+-[0-9]{2}'
SPEC="docs/spec.md"

ROOT="$(git rev-parse --show-toplevel)" || exit 2
cd "$ROOT" || exit 2

check() { # $1 = changed files, $2 = message, $3 = spec text, $4 = label
  local files="$1" msg="$2" spec="$3" label="$4" covers id rc=0
  printf '%s\n' "$files" | grep -qE "$APP_PATHS" || return 0
  covers="$(printf '%s\n' "$msg" | grep -E '^Covers: ' || true)"
  if [ -z "$covers" ]; then
    echo "[spec-refs] BLOCKED ($label): app code changed; add a line 'Covers: AC-XXX-NN, ...' (IDs from $SPEC)." >&2
    return 1
  fi
  for id in $(printf '%s\n' "$covers" | grep -oE "$AC_RE" | sort -u); do
    printf '%s\n' "$spec" | grep -qE "^\| *$id *\|" || { echo "[spec-refs] BLOCKED ($label): $id is not defined in $SPEC." >&2; rc=1; }
  done
  printf '%s\n' "$covers" | grep -qE "$AC_RE" || { echo "[spec-refs] BLOCKED ($label): 'Covers:' line has no AC ID." >&2; rc=1; }
  return "$rc"
}

case "${1:-}" in
  --staged)
    [ "${2:-}" = "--msg-file" ] && [ -n "${3:-}" ] || { echo "Usage: $0 --staged --msg-file <file>" >&2; exit 64; }
    check "$(git diff --cached --name-only)" "$(cat "$3")" "$(git show ":$SPEC" 2>/dev/null || cat "$SPEC" 2>/dev/null)" "message"
    ;;
  --range)
    [ -n "${2:-}" ] || { echo "Usage: $0 --range BASE..HEAD" >&2; exit 64; }
    RANGE="$2"; EMPTY="$(git hash-object -t tree /dev/null)"
    # First push in CI: base is the empty tree, so check every commit reachable from HEAD.
    [ "${RANGE%%..*}" = "$EMPTY" ] && { RANGE="${RANGE##*..}"; [ -n "$RANGE" ] || RANGE=HEAD; }
    rc=0
    for sha in $(git rev-list --no-merges "$RANGE"); do
      check "$(git diff-tree --no-commit-id --name-only -r "$sha")" "$(git log -1 --format=%B "$sha")" \
            "$(git show "$sha:$SPEC" 2>/dev/null)" "${sha:0:8}" || rc=1
    done
    exit "$rc"
    ;;
  *) echo "Usage: $0 --staged --msg-file <file> | --range BASE..HEAD" >&2; exit 64 ;;
esac
