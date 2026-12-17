#!/usr/bin/env python3
# nexxo-fp: 08584a7f
"""Compute, check and fix the nexxo-fp fingerprint line (AGENTS.md rule 1).

Usage:
  python3 scripts/fingerprint.py hash <path>             # print the 8-hex fingerprint for a repo path
  python3 scripts/fingerprint.py check <path>...         # exit 1 if a file lacks the right line
  python3 scripts/fingerprint.py fix <path>...           # add or correct the line in place
  python3 scripts/fingerprint.py check --staged          # files staged for commit (pre-commit hook)
  python3 scripts/fingerprint.py check --range BASE..HEAD   # files changed in a commit range (CI)
  python3 scripts/fingerprint.py check --all             # every tracked file
  python3 scripts/fingerprint.py code                    # print and validate the candidate code

The candidate code is read from AGENTS.md ("Candidate code: NX-<16 digits>") and must pass the Luhn
check. The hash is the first 8 hex characters of SHA-256("<candidate code>:<path from repo root>").
Placement: line 1; line 2 after a shebang; line 2 inside YAML front matter (a file starting with
"---"), because front matter must start on line 1.
"""

from __future__ import annotations

import hashlib
import re
import subprocess
import sys
from pathlib import Path

MARK = "nexxo-fp:"
FP_RE = re.compile(r"nexxo-fp:\s*([0-9a-f]{8})\b")
CODE_RE = re.compile(r"^Candidate code:\s*(NX-\d+)\s*$", re.M)

# Files that cannot hold comments, or must stay byte-exact.
SKIP_NAMES = {"LICENSE", "package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lockb", "go.sum", "Cargo.lock"}
SKIP_SUFFIXES = {
    ".json", ".lock", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".svg", ".woff", ".woff2",
    ".ttf", ".pdf", ".zip", ".gz",
}

HASH_STYLE = "# {} {}"
STYLES = {
    # suffix -> template
    ".py": HASH_STYLE, ".sh": HASH_STYLE, ".bash": HASH_STYLE, ".yml": HASH_STYLE, ".yaml": HASH_STYLE,
    ".toml": HASH_STYLE, ".rb": HASH_STYLE, ".env": HASH_STYLE, ".example": HASH_STYLE, ".txt": HASH_STYLE,
    ".ts": "// {} {}", ".tsx": "// {} {}", ".js": "// {} {}", ".jsx": "// {} {}", ".mjs": "// {} {}",
    ".cjs": "// {} {}", ".go": "// {} {}", ".java": "// {} {}", ".kt": "// {} {}", ".rs": "// {} {}",
    ".c": "// {} {}", ".cs": "// {} {}", ".swift": "// {} {}", ".prisma": "// {} {}",
    ".css": "/* {} {} */", ".scss": "/* {} {} */",
    ".sql": "-- {} {}", ".lua": "-- {} {}",
    ".md": "<!-- {} {} -->", ".html": "<!-- {} {} -->", ".xml": "<!-- {} {} -->", ".vue": "<!-- {} {} -->",
    ".svelte": "<!-- {} {} -->",
}
HASH_NAMES = {".gitignore", ".gitattributes", ".dockerignore", ".editorconfig", "Dockerfile", "Makefile", ".npmrc"}


def repo_root() -> Path:
    out = subprocess.run(["git", "rev-parse", "--show-toplevel"], capture_output=True, text=True)
    if out.returncode != 0:
        sys.exit("[fingerprint] not inside a git repository")
    return Path(out.stdout.strip())


def luhn_ok(digits: str) -> bool:
    total = 0
    for i, ch in enumerate(reversed(digits)):
        n = int(ch)
        if i % 2:
            n *= 2
            if n > 9:
                n -= 9
        total += n
    return total % 10 == 0


def candidate_code(root: Path) -> str:
    text = (root / "AGENTS.md").read_text(encoding="utf-8")
    m = CODE_RE.search(text)
    if not m:
        sys.exit("[fingerprint] AGENTS.md has no line 'Candidate code: NX-<16 digits>'")
    code = m.group(1)
    digits = code[3:]
    if len(digits) != 16 or not luhn_ok(digits):
        sys.exit(f"[fingerprint] candidate code {code} is not 16 digits passing the Luhn check")
    return code


def fp(code: str, rel: str) -> str:
    return hashlib.sha256(f"{code}:{rel}".encode("utf-8")).hexdigest()[:8]


def style_for(rel: str) -> str | None:
    p = Path(rel)
    if p.name in SKIP_NAMES or p.suffix.lower() in SKIP_SUFFIXES:
        return None
    if p.name in HASH_NAMES or rel.startswith(".githooks/"):
        return HASH_STYLE
    return STYLES.get(p.suffix.lower())


def slot(lines: list[str]) -> int:
    """Index of the line that must hold the fingerprint."""
    if lines and (lines[0].startswith("#!") or lines[0].rstrip("\r\n") == "---"):
        return 1
    return 0


def expected_line(rel: str, code: str, lines: list[str]) -> str | None:
    style = style_for(rel)
    if style is None:
        return None
    if lines and lines[0].rstrip("\r\n") == "---":
        style = HASH_STYLE  # YAML comment inside front matter
    return style.format(MARK, fp(code, rel))


def read_text(root: Path, rel: str, rev: str | None) -> str | None:
    """Working tree when rev is None; the index when rev is ""; a commit otherwise."""
    if rev is None:
        path = root / rel
        if not path.is_file():
            return None
        data = path.read_bytes()
    else:
        out = subprocess.run(["git", "show", f"{rev}:{rel}"], capture_output=True, cwd=root)
        if out.returncode != 0:
            return None
        data = out.stdout
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        return None


def check_file(root: Path, rel: str, code: str, rev: str | None = None) -> str | None:
    text = read_text(root, rel, rev)
    if text is None:
        return None
    lines = text.splitlines(keepends=True)
    want = expected_line(rel, code, lines)
    if want is None:
        return None
    i = slot(lines)
    got = lines[i].rstrip("\r\n") if i < len(lines) else ""
    if got == want:
        return None
    return f"{rel}: line {i + 1} must be '{want}'" + (f" (found '{got}')" if MARK in got else "")


def fix_file(root: Path, rel: str, code: str) -> bool:
    path = root / rel
    lines = path.read_text(encoding="utf-8").splitlines(keepends=True)
    want = expected_line(rel, code, lines)
    if want is None:
        return False
    i = slot(lines)
    if i < len(lines) and MARK in lines[i]:
        if lines[i].rstrip("\r\n") == want:
            return False
        lines[i] = want + "\n"
    else:
        lines.insert(i, want + "\n")
    path.write_text("".join(lines), encoding="utf-8")
    return True


def git_list(args: list[str], root: Path) -> list[str]:
    out = subprocess.run(["git", *args], capture_output=True, text=True, cwd=root)
    if out.returncode != 0:
        sys.exit(f"[fingerprint] git {' '.join(args)} failed: {out.stderr.strip()}")
    return [x for x in out.stdout.splitlines() if x]


def to_rel(root: Path, p: str) -> str:
    path = Path(p)
    if not path.is_absolute():
        path = (Path.cwd() / path).resolve()
    return path.resolve().relative_to(root.resolve()).as_posix()


def main(argv: list[str]) -> int:
    if not argv:
        print(__doc__)
        return 64
    root = repo_root()
    cmd, rest = argv[0], argv[1:]
    code = candidate_code(root)
    if cmd == "code":
        print(code)
        return 0
    if cmd == "hash":
        if len(rest) != 1:
            print("Usage: fingerprint.py hash <path from repo root>", file=sys.stderr)
            return 64
        print(fp(code, rest[0]))
        return 0
    if cmd not in ("check", "fix"):
        print(__doc__)
        return 64
    rev: str | None = None
    if rest[:1] == ["--staged"]:
        files = git_list(["diff", "--cached", "--name-only", "--diff-filter=ACMR"], root)
        rev = ""
    elif rest[:1] == ["--range"] and len(rest) == 2 and ".." in rest[1]:
        base, head = rest[1].split("..", 1)
        rev = head or "HEAD"
        files = git_list(["diff", "--name-only", "--diff-filter=ACMR", base, rev], root)
    elif rest[:1] == ["--all"]:
        files = git_list(["ls-files"], root)
    else:
        files = [to_rel(root, p) for p in rest]
    if cmd == "fix":
        if rev is not None:
            print("[fingerprint] fix works on the working tree only; pass paths", file=sys.stderr)
            return 64
        for rel in files:
            if (root / rel).is_file() and fix_file(root, rel, code):
                print(f"fixed {rel}")
        return 0
    problems = [p for rel in files if (p := check_file(root, rel, code, rev))]
    for p in problems:
        print(f"  x {p}", file=sys.stderr)
    if problems:
        print("[fingerprint] BLOCKED. Run: python3 scripts/fingerprint.py fix <path>", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
