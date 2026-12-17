#!/usr/bin/env bash
# nexxo-fp: 390ddc6f
# test-gates.sh · Self-tests for the gates: each must pass good input and block bad input.
#
# Usage:
#   bash scripts/test-gates.sh
# Builds throwaway repositories under a temp directory; never touches this repository's history.

set -uo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
fail=0
expect() { # $1 = name, $2 = expected exit code, rest = command
  local name="$1" want="$2"; shift 2
  "$@" >"$TMP/out" 2>&1; local rc=$?
  if [ "$rc" -eq "$want" ]; then echo "OK   $name"; else echo "FAIL $name (exit $rc, want $want)"; sed 's/^/     /' "$TMP/out"; fail=1; fi
}

# A scratch repo with this repo's AGENTS.md and scripts.
R="$TMP/repo"; mkdir -p "$R/scripts" "$R/agent-log" "$R/docs" "$R/src"
cp "$HERE"/scripts/*.sh "$HERE"/scripts/*.py "$R/scripts/"
cp "$HERE/AGENTS.md" "$R/" ; cp "$HERE/agent-log/TEMPLATE.md" "$R/agent-log/"
cp "$HERE/docs/spec.md" "$R/docs/"
git -C "$R" init -q -b main
git -C "$R" config user.email t@example.invalid; git -C "$R" config user.name test
cd "$R" || exit 1
CODE="$(python3 scripts/fingerprint.py code)"

# --- fingerprint -------------------------------------------------------------
want="$(printf '%s' "$CODE:src/ledger.ts" | shasum -a 256 2>/dev/null | cut -c1-8)"
[ -n "$want" ] || want="$(printf '%s' "$CODE:src/ledger.ts" | sha256sum | cut -c1-8)"
expect "fp: hash matches the AGENTS.md shell recipe" 0 test "$(python3 scripts/fingerprint.py hash src/ledger.ts)" = "$want"
printf 'export const x = 1;\n' > src/ledger.ts
expect "fp: missing line is blocked" 1 python3 scripts/fingerprint.py check src/ledger.ts
python3 scripts/fingerprint.py fix src/ledger.ts >/dev/null
expect "fp: fix writes the line on line 1" 0 test "$(head -1 src/ledger.ts)" = "// nexxo-fp: $want"
expect "fp: fixed file passes" 0 python3 scripts/fingerprint.py check src/ledger.ts
cp src/ledger.ts src/other.ts
expect "fp: line copied to another path is blocked" 1 python3 scripts/fingerprint.py check src/other.ts
printf '#!/usr/bin/env bash\necho hi\n' > src/run.sh; python3 scripts/fingerprint.py fix src/run.sh >/dev/null
expect "fp: shebang stays on line 1, fp on line 2" 0 test "$(sed -n 1p src/run.sh)$(sed -n 2p src/run.sh | cut -c1-10)" = "#!/usr/bin/env bash# nexxo-fp"
printf -- '---\nname: x\n---\nbody\n' > src/agent.md; python3 scripts/fingerprint.py fix src/agent.md >/dev/null
expect "fp: front matter keeps --- on line 1, YAML comment on line 2" 0 test "$(sed -n 1p src/agent.md)$(sed -n 2p src/agent.md | cut -c1-10)" = "---# nexxo-fp"
printf '{}\n' > src/a.json
expect "fp: JSON is skipped" 0 python3 scripts/fingerprint.py check src/a.json
sed 's/^Candidate code: .*/Candidate code: NX-4812779228986707/' AGENTS.md > "$TMP/A" && cp AGENTS.md "$TMP/A.bak" && cp "$TMP/A" AGENTS.md
expect "fp: candidate code failing Luhn is rejected" 1 python3 scripts/fingerprint.py code
cp "$TMP/A.bak" AGENTS.md

# --- commit message ----------------------------------------------------------
m() { printf '%b' "$1" > "$TMP/msg"; bash scripts/check-commit-msg.sh "$TMP/msg"; }
expect "msg: good subject + Agent line" 0 m 'feat(ledger): post entries\n\nbody\n\nAgent: Claude Code / claude-opus-5-5\n'
expect "msg: Agent line not last is blocked" 1 m 'feat: x\n\nAgent: Claude Code / m\nCo-Authored-By: a <b@c>\n'
expect "msg: missing Agent line is blocked" 1 m 'feat: x\n'
expect "msg: non-conventional subject is blocked" 1 m 'Add stuff\n\nAgent: Claude Code / m\n'
expect "msg: 101-char subject is blocked" 1 m "docs: $(python3 -c 'print("é"*95)')\n\nAgent: a / b\n"

# --- spec references ---------------------------------------------------------
git add -A >/dev/null
printf 'feat: x\n\nAgent: a / b\n' > "$TMP/msg"
expect "spec: app change without Covers is blocked" 1 bash scripts/check-spec-refs.sh --staged --msg-file "$TMP/msg"
printf 'feat: x\n\nCovers: AC-LED-99\n\nAgent: a / b\n' > "$TMP/msg"
expect "spec: unknown AC is blocked" 1 bash scripts/check-spec-refs.sh --staged --msg-file "$TMP/msg"
printf 'feat: x\n\nCovers: AC-LED-01, AC-TRF-01\n\nAgent: a / b\n' > "$TMP/msg"
expect "spec: known ACs pass" 0 bash scripts/check-spec-refs.sh --staged --msg-file "$TMP/msg"
git commit -qm "$(cat "$TMP/msg")" --no-verify

# --- agent-log ---------------------------------------------------------------
LOG="$(bash scripts/new-agent-log.sh "Ledger core" "Claude Code" "claude-haiku-5-5")"
expect "log: generated name matches the rule" 0 bash -c "printf '%s' '$LOG' | grep -qE '^agent-log/[0-9]{8}-[0-9]{6}-ledger-core\.md$'"
expect "log: generated file is fingerprinted" 0 python3 scripts/fingerprint.py check "$LOG"
git add "$LOG"
expect "log: new complete log passes" 0 bash scripts/check-agent-log.sh --staged
git commit -qm "docs: log" --no-verify
printf 'edit\n' >> "$LOG"; git add "$LOG"
expect "log: editing a committed log is blocked" 1 bash scripts/check-agent-log.sh --staged
git checkout -q HEAD -- "$LOG"
git rm -q "$LOG"
expect "log: deleting a committed log is blocked" 1 bash scripts/check-agent-log.sh --staged
git reset -q HEAD -- "$LOG"; git checkout -q HEAD -- "$LOG"
printf '# x\n' > agent-log/bad-name.md; git add agent-log/bad-name.md
expect "log: badly named log is blocked" 1 bash scripts/check-agent-log.sh --staged
git rm -q --cached agent-log/bad-name.md; rm agent-log/bad-name.md

# --- claude-guard ------------------------------------------------------------
hook() { printf '{"tool_input":{"file_path":"%s"}}' "$2" | CLAUDE_PROJECT_DIR="$R" bash scripts/claude-guard.sh "$1"; }
expect "guard: editing a committed log is blocked" 2 hook pre "$R/$LOG"
expect "guard: writing a new file is allowed" 0 hook pre "$R/src/new.ts"
printf 'x\n' > src/new.ts
expect "guard: file without fingerprint is flagged after write" 2 hook post "$R/src/new.ts"
python3 scripts/fingerprint.py fix src/new.ts >/dev/null
expect "guard: fingerprinted file passes after write" 0 hook post "$R/src/new.ts"

# --- static money check -------------------------------------------------------
mf() { # one file at a time: drop the previous one first
  git rm -q -r --cached --ignore-unmatch api >/dev/null; rm -rf api; mkdir -p "$(dirname "$1")"; printf '%b' "$2" > "$1"; git add "$1"; python3 scripts/check-money-float.py --all; }
expect "money: bigint and digit strings pass" 0 mf api/src/money/m.ts '// never Number(x) or parseFloat\nconst a = BigInt(body.amount);\n'
expect "money: parseFloat is blocked" 1 mf api/src/money/m.ts 'const a = parseFloat(body.amount);\n'
expect "money: Number() is blocked" 1 mf api/src/money/m.ts 'const a = Number(row.balance);\n'
expect "money: toFixed is blocked" 1 mf api/src/money/m.ts 'const s = (c / 100).toFixed(2);\n'
expect "money: parseInt on an amount is blocked" 1 mf api/src/money/m.ts 'const a = parseInt(body.amount, 10);\n'
expect "money: parseInt on a page limit passes" 0 mf api/src/money/m.ts 'const limit = Number.parseInt(raw, 10);\n'
expect "money: amount field typed number is blocked" 1 mf api/src/money/m.ts 'type T = { amountCents: number };\n'
expect "money: float SQL type is blocked" 1 mf api/migrations/9_x.sql 'CREATE TABLE t (amount double precision);\n'
expect "money: exact numeric in SQL passes" 0 mf api/migrations/9_x.sql '-- a real comment\nDECLARE total numeric;\n'
expect "money: Number() outside the money path passes" 0 mf api/src/auth/r.ts 'const n = Number(rows[0].n);\n'
git rm -q --cached -r api >/dev/null; rm -rf api

exit "$fail"
