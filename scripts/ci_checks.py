#!/usr/bin/env python3
"""Dependency-free repository checks used by local development and CI."""

from __future__ import annotations

import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
SKIPPED_DIRECTORIES = {".git", "node_modules", "coverage", "dist"}
JAVASCRIPT_SUFFIXES = {".js", ".mjs", ".cjs"}
TEXT_SUFFIXES = JAVASCRIPT_SUFFIXES | {
    ".json",
    ".md",
    ".py",
    ".rs",
    ".sh",
    ".ts",
    ".yaml",
    ".yml",
}


def repository_files() -> list[Path]:
    """Return checked-in-style project files without generated dependencies."""
    return [
        path
        for path in ROOT.rglob("*")
        if path.is_file()
        and not any(part in SKIPPED_DIRECTORIES for part in path.relative_to(ROOT).parts)
    ]


def check_javascript(path: Path) -> str | None:
    result = subprocess.run(
        ["node", "--check", str(path)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    if result.returncode == 0:
        return None
    return (result.stderr or result.stdout).strip()


def check_json(path: Path) -> str | None:
    try:
        json.loads(path.read_text(encoding="utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        return str(error)
    return None


def check_conflict_markers(path: Path) -> str | None:
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except UnicodeDecodeError:
        return None
    for number, line in enumerate(lines, start=1):
        if line.startswith(("<<<<<<< ", ">>>>>>> ")):
            return f"unresolved merge marker at line {number}"
    return None


def main() -> int:
    failures: list[str] = []
    javascript_count = 0
    json_count = 0
    text_count = 0

    for path in repository_files():
        relative = path.relative_to(ROOT)
        error = None
        if path.suffix in JAVASCRIPT_SUFFIXES:
            javascript_count += 1
            error = check_javascript(path)
        elif path.suffix == ".json":
            json_count += 1
            error = check_json(path)

        if error:
            failures.append(f"{relative}: {error}")

        if path.suffix in TEXT_SUFFIXES:
            text_count += 1
            marker_error = check_conflict_markers(path)
            if marker_error:
                failures.append(f"{relative}: {marker_error}")

    for failure in failures:
        print(f"ERROR {failure}", file=sys.stderr)
    if failures:
        print(f"Repository checks failed with {len(failures)} error(s).", file=sys.stderr)
        return 1

    print(
        "Repository checks passed: "
        f"{javascript_count} JavaScript files, {json_count} JSON files, "
        f"{text_count} text files scanned for merge markers."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
