#!/usr/bin/env bash
# nexxo-fp: f66d2bbf
# new-agent-log.sh · Create a new agent-log file with a UTC timestamp name (AGENTS.md rule 2).
#
# Usage:
#   bash scripts/new-agent-log.sh <short-task-name> [tool] [model]
# Prints the path. Fill it in once, when the task is done; never edit it after commit.

set -euo pipefail
[ -n "${1:-}" ] || { echo "Usage: $0 <short-task-name> [tool] [model]" >&2; exit 64; }
name="$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9]+/-/g; s/^-+//; s/-+$//')"
ROOT="$(git rev-parse --show-toplevel)"
file="agent-log/$(date -u +%Y%m%d-%H%M%S)-$name.md"
[ ! -e "$ROOT/$file" ] || { echo "exists: $file" >&2; exit 1; }
sed -e "s|{{TOOL}}|${2:-<tool>}|; s|{{MODEL}}|${3:-<model>}|" "$ROOT/agent-log/TEMPLATE.md" \
  | grep -v 'nexxo-fp:' > "$ROOT/$file"
python3 "$ROOT/scripts/fingerprint.py" fix "$ROOT/$file" >/dev/null
echo "$file"
