---
name: markdown-comments
description: Add, read, reply to, resolve, and delete structured comments in Markdown files. Comments use HTML comment syntax with JSON payloads, anchored to specific text passages via exact match with prefix/suffix disambiguation. Use this skill when asked to review, comment on, or annotate Markdown documents.
version: 1.0.0
tags: [skill, comments, review, annotation, markdown]
scripts:
  - validate-comments.py
---

# Markdown Comments

Structured comments embedded in Markdown files as HTML comments containing JSON. Compatible with all standard Markdown parsers (comments are invisible to renderers that don't implement this spec).

Full specification: [`spec/markdown-comments-1.0.md`](../../spec/markdown-comments-1.0.md)

## Comment Format

```markdown
Target paragraph text here.

<!-- comment
{
  "id": "a1b2c3d4",
  "type": "issue",
  "target": {
    "exact": "Target paragraph",
    "prefix": "",
    "suffix": " text here."
  },
  "content": "Your comment text.",
  "reasoning": "Why this comment was made.",
  "created": {
    "timestamp": "2025-02-09T12:00:00Z",
    "author": "reviewer"
  },
  "status": "open",
  "replies": []
}
-->
```

## Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `id` | string | YES | Short random hex (e.g. `"a1b2c3d4"`) — must not collide with existing IDs in the file |
| `type` | string | NO | `comment` (default), `suggestion`, `question`, `issue`, or `praise` |
| `target.exact` | string | YES | Exact text from the Markdown source (including any `**`, `#`, etc.) |
| `target.prefix` | string | NO | Up to 50 chars before the target for disambiguation; trim to word boundary |
| `target.suffix` | string | NO | Up to 50 chars after the target for disambiguation; trim to word boundary |
| `content` | string | YES | The comment text |
| `reasoning` | string | NO | Explanation when the comment isn't self-explanatory |
| `created.timestamp` | string | YES | ISO-8601 timestamp |
| `created.author` | string | NO | Author identifier |
| `status` | string | NO | `open` (default), `resolved`, or `archived` |
| `replies` | array | NO | Reply objects with `id`, `content`, and `created` |

Comment `id` values MUST be unique within the document. IDs are opaque strings, stable across revisions (editing content/status doesn't change the ID).

`target.exact` contains raw Markdown source including newlines and formatting (`**bold**`, `_italic_`). Writers MUST NOT strip formatting, except for escaping `--` as `\u002d\u002d` per §1.2.

Writers MAY include extension fields prefixed with `x-{toolname}-`. Readers ignore unrecognized fields. Example: `"x-reviewbot-confidence": 0.92`

## Critical Rules

1. **Escaping**: Any `--` in JSON string values MUST be escaped as `\u002d\u002d` to prevent breaking the HTML comment.
2. **Placement**: Comments go AFTER the block element (paragraph, heading, code block, list item) containing the target text, separated by a blank line.
3. **Target matching**: `target.exact` must match the Markdown source exactly. Always include `prefix` and `suffix` for disambiguation.
4. **Prefix/suffix**: Extract from the Markdown source around the target. Limit to 50 characters. Trim prefix to start at a word boundary; trim suffix to end at a word boundary. Include structural elements like headings in prefix when needed to disambiguate identical text.
5. **No nesting**: Never place a comment inside another HTML comment or inside a fenced code block.
6. **Multiple comments on same block**: Order by position of target within the block.

## Comment Types

- `comment` — General feedback, observations, notes
- `suggestion` — Proposing a specific change
- `question` — Asking for clarification
- `issue` — Flagging a problem or error
- `praise` — Positive feedback

Use the appropriate type — not everything is a generic `comment`.

## Operations

### Adding Comments

1. Read the file to understand existing comments and content.
2. Check existing comment IDs to avoid collisions.
3. Place the comment block after the paragraph/heading/code block containing the target text.
4. Always include `prefix` and `suffix`.
5. Include `reasoning` when the comment isn't self-explanatory.

### Replying

Add a reply object to the existing comment's `replies` array in-place. Replies must not have their own `target` field — they inherit the parent comment's target. Keep replies ordered chronologically.

Reply IDs MUST use the format `{commentId}|{replyId}` where `commentId` is the parent comment's id and `replyId` is unique within that comment.

```json
{
  "id": "a1b2c3d4|b2c3d4e5",
  "content": "Reply text here.",
  "created": {
    "timestamp": "2025-02-09T13:00:00Z",
    "author": "author"
  }
}
```

### Resolving

Change `"status": "open"` to `"status": "resolved"` in the existing comment block.

### Archiving

Change `"status": "open"` to `"status": "archived"`. The comment stays in the file for historical record but should be treated as hidden. Use archiving to preserve history; use deletion when the comment should leave no trace.

### Deleting

Remove the entire `<!-- comment ... -->` block. Collapse any resulting 3+ consecutive newlines down to 2.

## Disambiguation Example

When the same text appears multiple times, use prefix to include structural context:

```markdown
## Introduction

The quick brown fox jumps over the lazy dog.

## Conclusion

The quick brown fox jumps over the lazy dog. This is the final occurrence.

<!-- comment
{
  "id": "f9e8d7c6",
  "type": "comment",
  "target": {
    "exact": "quick brown fox",
    "prefix": "## Conclusion\n\nThe ",
    "suffix": " jumps over the lazy dog. This is the final"
  },
  "content": "Consider a more descriptive example.",
  "created": {
    "timestamp": "2025-02-09T12:00:00Z",
    "author": "reviewer"
  },
  "status": "open"
}
-->
```

## Reading Comments

When reading comments from a file:
- Ignore any unrecognized fields — the schema may be extended.
- Treat unknown `type` values as `comment`.
- Treat unknown `status` values as `open`.
- If `target.exact` doesn't match any text in the document, the comment is unanchored — report it but note the target text may have been edited.

## After Making Changes

You **MUST** validate after making all changes by running:

```bash
python3 scripts/validate-comments.py <file.md>
```

If validation fails, fix the errors and re-validate until exit 0. Common failures: unescaped `--` in JSON strings (use `\u002d\u002d`), missing required fields, unanchored targets.

Then summarize what you did (e.g. "Added 3 comments: 1 issue, 1 suggestion, 1 question").
