#!/usr/bin/env python3
# nexxo-fp: 80676ac6
"""check-money-float.py · Static money check: no floating point on the money path.

Usage:
  python3 scripts/check-money-float.py --all        # every tracked .ts/.tsx/.sql file on the money path
  python3 scripts/check-money-float.py <path>...    # these files

Blocks, outside comments and test files:
  1. parseFloat, .toFixed(, Number( or Math.round/floor/ceil/trunc anywhere on the money path.
  2. parseInt on a line that names an amount, a balance or cents.
  3. A field whose name holds amount, balance, cents or total typed `number`.
  4. A floating-point SQL type (real, double precision, float) in a migration.
The money path is MONEY_DIRS and MONEY_FILES below. Number() outside it, such as a failure count in auth, is not
money and is not checked. Depends only on Python 3 and git. No bypass: fix the source, not this script.
"""
import re
import subprocess
import sys

MONEY_DIRS = ("api/src/ledger/", "api/src/money/", "api/src/audit/", "api/migrations/")
MONEY_FILES = {
    "web/src/money.ts", "web/src/history.ts", "web/src/api.ts", "web/src/types.ts", "web/src/idempotency.ts",
    "web/src/components/SendForm.tsx", "web/src/components/TopUpForm.tsx",
    "web/src/components/Wallet.tsx", "web/src/components/History.tsx",
}
EXTS = (".ts", ".tsx", ".sql")

FLOAT_CALL = re.compile(r"\bparseFloat\b|\.toFixed\s*\(|(?<![.\w])Number\s*\(|\bMath\.(round|floor|ceil|trunc)\b")
PARSE_INT = re.compile(r"\bparseInt\b")
MONEY_WORD = re.compile(r"amount|balance|cents", re.I)
NUMBER_FIELD = re.compile(r"\w*(amount|balance|cents|total)\w*\??\s*:\s*number\b", re.I)
SQL_FLOAT = re.compile(r"\b(real|double\s+precision|float[48]?)\b", re.I)


def on_money_path(path):
    if not path.endswith(EXTS) or ".test." in path:
        return False
    return path.startswith(MONEY_DIRS) or path in MONEY_FILES


def code_lines(path, text):
    """Yield (line number, code without comments)."""
    sql = path.endswith(".sql")
    in_block = False
    for n, line in enumerate(text.splitlines(), 1):
        if in_block:
            if "*/" not in line:
                continue
            line = line.split("*/", 1)[1]
            in_block = False
        line = re.sub(r"/\*.*?\*/", "", line)
        if "/*" in line:
            line, in_block = line.split("/*", 1)[0], True
        line = re.sub(r"--.*$", "", line) if sql else re.sub(r"(^|\s)//.*$", "", line)
        if line.strip():
            yield n, line


def problems(path, text):
    for n, line in code_lines(path, text):
        if path.endswith(".sql"):
            if SQL_FLOAT.search(line):
                yield n, "floating-point SQL type"
            continue
        if FLOAT_CALL.search(line):
            yield n, "parseFloat, toFixed, Number() or Math rounding on the money path"
        if PARSE_INT.search(line) and MONEY_WORD.search(line):
            yield n, "parseInt on an amount, balance or cents"
        if NUMBER_FIELD.search(line):
            yield n, "money field typed number"


def main(argv):
    if argv == ["--all"]:
        out = subprocess.run(["git", "ls-files"], capture_output=True, text=True, check=True).stdout
        paths = [p for p in out.splitlines() if on_money_path(p)]
    elif argv and not any(a.startswith("-") for a in argv):
        paths = [p for p in argv if p.endswith(EXTS)]
    else:
        print("Usage: python3 scripts/check-money-float.py --all | <path>...", file=sys.stderr)
        return 64
    bad = 0
    for path in paths:
        with open(path, encoding="utf-8") as f:
            text = f.read()
        for n, why in problems(path, text):
            print(f"{path}:{n}: {why}")
            bad += 1
    if bad:
        print(f"money-float: {bad} problem(s). Amounts are bigint minor units and digit strings (AGENTS.md, Money).",
              file=sys.stderr)
        return 1
    print(f"money-float: {len(paths)} file(s) on the money path, no floating point")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
