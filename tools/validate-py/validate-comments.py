#!/usr/bin/env python3
# Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
# SPDX-License-Identifier: Apache-2.0

"""
Markdown Comments Validator

Validates Markdown files against the Markdown Comments specification v1.0,
defined in spec/markdown-comments-1.0.md at the repository root.

Usage: python3 validate-comments.py <file.md> [file2.md ...]

Exit 0 = pass, 1 = errors found, 2 = usage error.
Zero dependencies — stdlib only.
"""

import json
import re
import sys

KNOWN_TYPES = {"comment", "suggestion", "question", "issue", "praise"}
KNOWN_STATUSES = {"open", "resolved", "archived"}


def find_fenced_code_ranges(src):
    """Return list of (start, end) byte offsets for fenced code blocks."""
    ranges = []
    i = 0
    lines = src.split("\n")
    pos = 0
    line_offsets = []
    for line in lines:
        line_offsets.append(pos)
        pos += len(line) + 1

    idx = 0
    while idx < len(lines):
        m = re.match(r"^ {0,3}(`{3,}|~{3,})", lines[idx])
        if m:
            fence_char = m.group(1)[0]
            fence_len = len(m.group(1))
            start = line_offsets[idx]
            idx += 1
            while idx < len(lines):
                cm = re.match(r"^ {0,3}" + re.escape(fence_char) + "{" + str(fence_len) + r",}\s*$", lines[idx])
                if cm:
                    end = line_offsets[idx] + len(lines[idx])
                    ranges.append((start, end))
                    idx += 1
                    break
                idx += 1
            else:
                ranges.append((start, len(src)))
        else:
            idx += 1
    return ranges


def inside_fenced_code(offset, ranges):
    for start, end in ranges:
        if start <= offset < end:
            return True
        if start > offset:
            break
    return False


def line_of(src, offset):
    return src[:offset].count("\n") + 1


def extract_comment_blocks(src, code_ranges):
    """Find all <!-- comment ... --> blocks outside fenced code."""
    blocks = []
    for m in re.finditer(r"<!--\s*comment[\s\n]", src):
        if inside_fenced_code(m.start(), code_ranges):
            continue
        close = src.find("-->", m.end())
        if close == -1:
            blocks.append({
                "json": "",
                "line": line_of(src, m.start()),
                "closed": False,
            })
            continue
        json_str = src[m.end():close].strip()
        blocks.append({
            "json": json_str,
            "line": line_of(src, m.start()),
            "closed": True,
            "start": m.start(),
            "end": close + 3,
        })
    return blocks


def strip_comment_blocks(src, blocks):
    """Return src without its closed comment blocks, so a target cannot match comment JSON (§4)."""
    parts = []
    pos = 0
    for block in blocks:
        if not block["closed"]:
            continue
        if block["start"] > pos:
            parts.append(src[pos:block["start"]])
        pos = max(pos, block["end"])
    parts.append(src[pos:])
    return "".join(parts)


def find_unescaped_dashes(json_str):
    """Check for literal -- inside JSON string values (not \\u002d\\u002d)."""
    in_string = False
    escaped = False
    count = 0
    for i, ch in enumerate(json_str):
        if escaped:
            escaped = False
            continue
        if ch == "\\":
            escaped = True
            continue
        if ch == '"':
            in_string = not in_string
            continue
        if in_string and ch == "-" and i + 1 < len(json_str) and json_str[i + 1] == "-":
            before = json_str[max(0, i - 6):i]
            if not before.endswith("\\u002d"):
                count += 1
    return count


def validate_schema(obj, file, line):
    """Validate JSON object against RFC §2."""
    diags = []

    def err(rule, msg):
        diags.append(("error", file, line, rule, msg))

    def warn(rule, msg):
        diags.append(("warn", file, line, rule, msg))

    if not isinstance(obj, dict):
        err("§2.1", "Top-level JSON must be an object")
        return diags

    # §2.1 required fields
    for field in ("id", "content"):
        if field not in obj:
            err("§2.1", f'Missing required field "{field}"')
        elif not isinstance(obj[field], str):
            err("§2.1", f'"{field}" must be a string')

    if "target" not in obj:
        err("§2.3", 'Missing required field "target"')
    elif not isinstance(obj["target"], dict):
        err("§2.3", '"target" must be an object')
    else:
        t = obj["target"]
        if "exact" not in t:
            err("§2.3", 'Missing required field "target.exact"')
        elif not isinstance(t["exact"], str):
            err("§2.3", '"target.exact" must be a string')
        elif len(t["exact"]) == 0:
            err("§2.3", '"target.exact" must not be empty')
        for f in ("prefix", "suffix"):
            if f in t and not isinstance(t[f], str):
                err("§2.3", f'"target.{f}" must be a string')

    if "created" not in obj:
        err("§2.4", 'Missing required field "created"')
    elif not isinstance(obj["created"], dict):
        err("§2.4", '"created" must be an object')
    else:
        c = obj["created"]
        if "timestamp" not in c:
            err("§2.4", 'Missing required field "created.timestamp"')
        elif not isinstance(c["timestamp"], str):
            err("§2.4", '"created.timestamp" must be a string')
        if "author" in c and not isinstance(c["author"], str):
            err("§2.4", '"created.author" must be a string')

    # §2.2 type
    if "type" in obj:
        if not isinstance(obj["type"], str):
            err("§2.2", '"type" must be a string')
        elif obj["type"] not in KNOWN_TYPES:
            warn("§2.2", f'Unrecognized type "{obj["type"]}"')

    # §5 status
    if "status" in obj:
        if not isinstance(obj["status"], str):
            err("§5", '"status" must be a string')
        elif obj["status"] not in KNOWN_STATUSES:
            warn("§5", f'Unrecognized status "{obj["status"]}"')

    # §2.1 reasoning
    if "reasoning" in obj and not isinstance(obj["reasoning"], str):
        err("§2.1", '"reasoning" must be a string')

    # §2.5 replies
    if "replies" in obj:
        if not isinstance(obj["replies"], list):
            err("§2.5", '"replies" must be an array')
        else:
            for i, r in enumerate(obj["replies"]):
                if not isinstance(r, dict):
                    err("§2.5", f"replies[{i}] must be an object")
                    continue
                if "id" not in r:
                    err("§2.5", f'replies[{i}]: missing "id"')
                if "content" not in r:
                    err("§2.5", f'replies[{i}]: missing "content"')
                if "created" not in r:
                    err("§2.5", f'replies[{i}]: missing "created"')
                elif isinstance(r["created"], dict) and "timestamp" not in r["created"]:
                    err("§2.5", f'replies[{i}]: missing "created.timestamp"')
                if "target" in r:
                    err("§2.5", f'replies[{i}]: replies MUST NOT have "target"')

    return diags


def check_target(obj, body, file, line):
    """Warn if target.exact not found in document (§4.6).

    body is the document with its comment blocks stripped. Fenced code is searched,
    because §3 restricts where comments are placed, not what they may target.
    """
    t = obj.get("target")
    if not isinstance(t, dict):
        return []
    exact = t.get("exact")
    if not isinstance(exact, str) or len(exact) == 0:
        return []

    if exact not in body:
        trunc = exact[:60] + "…" if len(exact) > 60 else exact
        return [("warn", file, line, "§4.6", f'Unanchored: "{trunc}" not found in document')]
    return []


def validate_file(path):
    with open(path, "r", encoding="utf-8") as f:
        src = f.read()
    return validate_source(src, path)


def validate_source(src, file="<input>"):
    diags = []
    code_ranges = find_fenced_code_ranges(src)
    blocks = extract_comment_blocks(src, code_ranges)
    body = strip_comment_blocks(src, blocks)

    for block in blocks:
        line = block["line"]

        if not block["closed"]:
            diags.append(("error", file, line, "§1", "Unclosed comment block"))
            continue

        json_str = block["json"]
        if not json_str:
            diags.append(("error", file, line, "§1.1", "No JSON after comment identifier"))
            continue

        # §1.2 escaping
        dash_count = find_unescaped_dashes(json_str)
        if dash_count > 0:
            diags.append(("error", file, line, "§1.2", f"Unescaped \"--\" in JSON string ({dash_count}x). Use \\u002d\\u002d"))

        # Parse JSON
        try:
            obj = json.loads(json_str)
        except json.JSONDecodeError as e:
            diags.append(("error", file, line, "§2", f"Invalid JSON: {e}"))
            continue

        diags.extend(validate_schema(obj, file, line))
        if isinstance(obj, dict):
            diags.extend(check_target(obj, body, file, line))

    return blocks, diags


def main():
    files = sys.argv[1:]
    if not files:
        print("Usage: python3 validate-comments.py <file.md> [file2.md ...]", file=sys.stderr)
        sys.exit(2)

    total_errors = 0
    total_warnings = 0
    total_comments = 0

    for path in files:
        blocks, diags = validate_source(open(path, encoding="utf-8").read(), path)
        total_comments += len(blocks)
        for level, f, line, rule, msg in diags:
            icon = "✗" if level == "error" else "⚠"
            print(f"{icon} {f}:{line} [{rule}] {msg}")
            if level == "error":
                total_errors += 1
            else:
                total_warnings += 1

    print(f"\n{len(files)} file(s), {total_comments} comment(s), {total_errors} error(s), {total_warnings} warning(s)")
    sys.exit(1 if total_errors > 0 else 0)


if __name__ == "__main__":
    main()
