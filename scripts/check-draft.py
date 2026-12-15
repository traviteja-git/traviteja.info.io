#!/usr/bin/env python3
"""Checks blog posts before they can be merged.

1. Fails while a post still has a personal-story marker:
       <!-- RAVI: your story about a DAG that broke on a backfill -->
   Automated drafts leave one wherever the post needs Ravi's own experience.
   Replace each marker with the real story (or delete it) and the check passes.
2. Compiles every ```python code block, so a snippet with a syntax error
   can't go live. Blocks that start with ">>>" (REPL sessions) are skipped,
   and so is a block right after a <!-- no-compile --> line.

Usage:
    python3 scripts/check-draft.py src/content/blog/my-post.md [...]
    python3 scripts/check-draft.py --code-only src/content/blog/my-post.md
"""
import re
import sys
from pathlib import Path

MARKER = re.compile(r"<!--\s*RAVI:", re.IGNORECASE)
FENCE = re.compile(r"^(\s*)(`{3,}|~{3,})\s*([\w+-]*)")


def python_blocks(lines):
    """Yields (start_line, code) for each ```python block."""
    i = 0
    skip_next = False
    while i < len(lines):
        line = lines[i]
        if line.strip() == "<!-- no-compile -->":
            skip_next = True
            i += 1
            continue
        m = FENCE.match(line)
        if m:
            indent, fence, lang = m.group(1), m.group(2), m.group(3).lower()
            start = i + 1
            j = start
            while j < len(lines) and not lines[j].strip().startswith(fence):
                j += 1
            body = [l[len(indent):] if l.startswith(indent) else l for l in lines[start:j]]
            if lang in ("python", "py", "python3") and not skip_next:
                code = "\n".join(body)
                if not code.lstrip().startswith(">>>"):
                    yield start + 1, code
            skip_next = False
            i = j + 1
            continue
        if line.strip():
            skip_next = False
        i += 1


def check(path, code_only):
    problems = []
    lines = Path(path).read_text(encoding="utf-8").splitlines()
    if not code_only:
        for n, line in enumerate(lines, 1):
            if MARKER.search(line):
                problems.append(f"{path}:{n}: personal-story marker still here: {line.strip()[:120]}")
    for start, code in python_blocks(lines):
        try:
            compile(code, f"{path}:{start}", "exec")
        except SyntaxError as e:
            problems.append(f"{path}:{start + (e.lineno or 1) - 1}: Python snippet does not compile: {e.msg}")
    return problems


def main(argv):
    code_only = "--code-only" in argv
    paths = [a for a in argv if not a.startswith("--")]
    if not paths:
        print("No posts to check.")
        return 0
    problems = []
    for p in paths:
        if Path(p).exists():
            problems += check(p, code_only)
    for p in problems:
        print(p)
        # GitHub Actions annotation, shown on the PR's Files tab
        loc, _, msg = p.partition(": ")
        file, _, line = loc.rpartition(":")
        print(f"::error file={file},line={line}::{msg}")
    if problems:
        print(f"\n{len(problems)} problem(s) found.")
        return 1
    print(f"Checked {len(paths)} post(s): no markers left, all Python snippets compile.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
