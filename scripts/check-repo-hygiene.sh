#!/usr/bin/env bash
# nexxo-fp: ee16c1fc
# check-repo-hygiene.sh · Repository hygiene before commit and in CI.
#
# Usage:
#   scripts/check-repo-hygiene.sh --staged             # pre-commit hook: lines added in the index
#   scripts/check-repo-hygiene.sh --range BASE..HEAD   # CI: changes in a commit range
#   scripts/check-repo-hygiene.sh --all                # every tracked file
#
# Blocks when:
#   1. Added content contains a secret (private key, token, hard-coded password, webhook URL).
#   2. A secret file is added (.env, keys, keystores).
#   3. Added content contains a merge-conflict marker.
#   4. Two paths differ only by case.
#   5. A file in scripts/ lacks a "Usage" line in its first 20 lines.
# Depends only on bash, git, grep, sed, awk. No bypass: fix the source, not this script.

set -uo pipefail

SELF="scripts/check-repo-hygiene.sh"

# Secret patterns (extended regex). Kept specific to avoid false alarms in docs.
SECRET_RES=(
  '-----BEGIN ([A-Z]+ )?PRIVATE KEY-----'
  'AKIA[0-9A-Z]{16}'
  'gh[pousr]_[A-Za-z0-9]{36,}'
  'github_pat_[A-Za-z0-9_]{40,}'
  'xox[abprs]-[A-Za-z0-9-]{10,}'
  'AIza[0-9A-Za-z_-]{35}'
  'sk-[A-Za-z0-9_-]{20,}'
  'eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}'
  'https://(discord(app)?\.com/api/webhooks|hooks\.slack\.com/services|open\.larksuite\.com/open-apis/bot/v2/hook)/[A-Za-z0-9/_-]+'
  '[Pp][Aa][Ss][Ss][Ww][Oo][Rr][Dd]|[Ss][Ee][Cc][Rr][Ee][Tt]|[Aa][Pp][Ii]_?[Kk][Ee][Yy]|[Aa][Cc][Cc][Ee][Ss][Ss]_?[Tt][Oo][Kk][Ee][Nn]|[Cc][Ll][Ii][Ee][Nn][Tt]_?[Ss][Ee][Cc][Rr][Ee][Tt]'
)
# The last pattern counts only as  <name> = "value of 8+ characters"  and not a placeholder.
ASSIGN_RE='[:=][[:space:]]*["'\''][^"'\''[:space:]]{8,}["'\'']'
PLACEHOLDER_RE='<[^>]*>|……|\.\.\.|example|EXAMPLE|xxxx|XXXX|changeme|CHANGEME|\$\{|\$\(|your[_-]|placeholder'

# Paths that must not be added (relative path, case-insensitive).
FORBIDDEN_FILE_RE='(^|/)\.env($|\.)|(^|/)\.dev\.vars$|\.(pem|key|p12|pfx|jks|keystore|ppk)$|(^|/)id_(rsa|ed25519|ecdsa)'
ALLOWED_FILE_RE='(^|/)\.env\.(example|sample)$'

MODE="${1:-}"
case "$MODE" in
  --staged|--all) ;;
  --range) RANGE="${2:-}"; [ -n "$RANGE" ] || { echo "Usage: $0 --range BASE..HEAD" >&2; exit 64; } ;;
  *) echo "Usage: $0 --staged | --range BASE..HEAD | --all" >&2; exit 64 ;;
esac

ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "[hygiene] not inside a git repository." >&2; exit 2; }
cd "$ROOT" || exit 2

FAIL=0
report() { echo "  ✗ $*" >&2; FAIL=1; }

# --- Files and added lines ---------------------------------------------------
case "$MODE" in
  --staged)
    FILES="$(git diff --cached --name-only --diff-filter=ACMR)"
    DIFF="$(git diff --cached -U0 --no-color --diff-filter=ACMR)"
    TREE_LIST="$(git ls-files --cached)"
    ;;
  --range)
    BASE="${RANGE%%..*}"; HEAD_REF="${RANGE##*..}"; [ -n "$HEAD_REF" ] || HEAD_REF=HEAD
    git rev-parse --verify -q "$BASE^{commit}" >/dev/null || { echo "[hygiene] commit not found: $BASE" >&2; exit 2; }
    git rev-parse --verify -q "$HEAD_REF^{commit}" >/dev/null || { echo "[hygiene] commit not found: $HEAD_REF" >&2; exit 2; }
    FILES="$(git diff --name-only --diff-filter=ACMR "$BASE" "$HEAD_REF")"
    DIFF="$(git diff -U0 --no-color --diff-filter=ACMR "$BASE" "$HEAD_REF")"
    TREE_LIST="$(git ls-tree -r --name-only "$HEAD_REF")"
    ;;
  --all)
    FILES="$(git ls-files --cached)"
    DIFF=""
    TREE_LIST="$FILES"
    ;;
esac

# Added lines as "<file>\t<content>"; this script itself is skipped.
added_lines() {
  if [ "$MODE" = "--all" ]; then
    while IFS= read -r f; do
      [ -n "$f" ] && [ "$f" != "$SELF" ] && [ -f "$f" ] || continue
      grep -Iq . "$f" 2>/dev/null || continue   # skip binary files
      sed "s#^#$f\t#" "$f"
    done <<< "$FILES"
  else
    printf '%s\n' "$DIFF" | awk -v self="$SELF" '
      /^\+\+\+ b\// { f = substr($0, 7); next }
      /^\+\+\+ /    { f = ""; next }
      /^\+/ && f != "" && f != self { print f "\t" substr($0, 2) }'
  fi
}

# 1 + 3. Secrets and merge-conflict markers in added lines
LINES="$(added_lines)"
if [ -n "$LINES" ]; then
  n=${#SECRET_RES[@]}
  for ((i = 0; i < n - 1; i++)); do
    hits="$(printf '%s\n' "$LINES" | grep -E -- "${SECRET_RES[$i]}" | cut -f1 | sort -u | head -5)"
    [ -z "$hits" ] || report "possible secret (pattern $((i + 1))) in: $(echo $hits)"
  done
  hits="$(printf '%s\n' "$LINES" | grep -E -- "(${SECRET_RES[$((n - 1))]})[A-Za-z_]*[[:space:]]*$ASSIGN_RE" | grep -vE -- "$PLACEHOLDER_RE" | cut -f1 | sort -u | head -5)"
  [ -z "$hits" ] || report "possible hard-coded password or key in: $(echo $hits)"
  hits="$(printf '%s\n' "$LINES" | grep -E $'\t(<<<<<<<|>>>>>>>)( |$)' | cut -f1 | sort -u | head -5)"
  [ -z "$hits" ] || report "merge-conflict marker in: $(echo $hits)"
fi

# 2. Secret files
while IFS= read -r f; do
  [ -n "$f" ] || continue
  if printf '%s\n' "$f" | grep -qiE "$FORBIDDEN_FILE_RE" && ! printf '%s\n' "$f" | grep -qiE "$ALLOWED_FILE_RE"; then
    report "secret file must not be committed: $f"
  fi
done <<< "$FILES"

# 4. Paths that differ only by case
dups="$(printf '%s\n' "$TREE_LIST" | sed '/^$/d' | sort -f | uniq -di | head -5)"
[ -z "$dups" ] || report "paths differ only by case: $(echo $dups)"

# 5. scripts/ carry a usage line
while IFS= read -r f; do
  case "$f" in scripts/*) ;; *) continue ;; esac
  if [ "$MODE" = "--range" ]; then
    head20="$(git show "$HEAD_REF:$f" 2>/dev/null | head -20)"
  elif [ "$MODE" = "--all" ]; then
    head20="$(head -20 "$f" 2>/dev/null)"
  else
    head20="$(git show ":$f" 2>/dev/null | head -20)"
  fi
  printf '%s\n' "$head20" | grep -qE 'Usage' || report "$f lacks a 'Usage' line in its first 20 lines"
done <<< "$(printf '%s\n' "$TREE_LIST" | grep '^scripts/' || true)"

if [ "$FAIL" -ne 0 ]; then
  cat >&2 <<'MSG'
[hygiene] BLOCKED. Fix the source: remove the secret (a leaked secret must be revoked and reissued),
unstage secret files (git rm --cached <file>), resolve merge conflicts, rename case-clashing paths.
Never use --no-verify.
MSG
  exit 1
fi
echo "[hygiene] OK ($MODE)."
exit 0
