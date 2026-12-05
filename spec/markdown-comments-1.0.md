# Markdown Comments Format Specification

## Version

1.0

## Status

Final

## Abstract

This document defines a structured comment format for Markdown documents using HTML comment syntax. Comments are embedded as HTML comments containing JSON data, enabling machine-readable annotations while maintaining compatibility with standard Markdown parsers.

## Conventions

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in RFC 2119.

## 1. Comment Syntax

### 1.1 Identification

A structured comment is an HTML comment whose content begins with the identifier `comment` followed by a JSON object.

```markdown
<!-- comment
{
  ...
}
-->
```

Parsers MUST recognize comments matching the pattern `<!--` followed by optional whitespace, followed by the string `comment`, followed by whitespace or a newline. Parsers MUST ignore HTML comments that do not match this pattern.

### 1.2 Escaping

Writers MUST escape any occurrence of `--` within JSON string values as `\u002d\u002d` to prevent premature HTML comment termination. Readers MUST correctly decode `\u002d\u002d` escape sequences in JSON string values. Readers cannot be expected to recover comments containing unescaped `--` sequences, as these may cause premature HTML comment termination.

### 1.3 Multiline

Comments MAY span multiple lines. The JSON content SHOULD be formatted with indentation for human readability.

### 1.4 Nesting

HTML comments cannot be nested per the HTML specification. Writers MUST NOT place structured comments inside other HTML comments.

## 2. JSON Schema

The JSON content MUST conform to the following schema.

### 2.1 Top-Level Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `id` | string | REQUIRED | Unique identifier for the comment (see §2.1.2) |
| `type` | string | OPTIONAL | Comment type (see §2.2). Defaults to `"comment"` |
| `target` | object | REQUIRED | Anchoring information (see §2.3) |
| `content` | string | REQUIRED | The comment text |
| `reasoning` | string | OPTIONAL | Explanation of why this comment was made |
| `created` | object | REQUIRED | Creation metadata (see §2.4) |
| `status` | string | OPTIONAL | `"open"`, `"resolved"`, or `"archived"`. Defaults to `"open"` |
| `replies` | array | OPTIONAL | Array of reply objects (see §2.5) |

Readers MUST ignore unrecognized fields. This enables forward-compatible schema extension.

### 2.1.1 Extension Fields

Fields whose names begin with `x-` are reserved for implementation-specific extensions. Writers MAY include `x-` fields at any level of the JSON structure. Readers MUST ignore `x-` fields they do not recognize.

Writers SHOULD namespace extension fields as `x-{toolname}-{field}` to avoid collisions between implementations.

Extensions allow tools to innovate without breaking other implementations. Broadly useful extensions may be promoted to the core schema in future spec versions.

```json
{
  "id": "1",
  "type": "comment",
  "x-reviewbot-source": "ai-review",
  "x-reviewbot-confidence": 0.92,
  "target": { "exact": "some text" },
  "content": "Consider rephrasing",
  "created": { "timestamp": "2026-01-01T00:00:00Z", "author": "assistant" }
}
```


### 2.1.2 Identifiers

Comment `id` values MUST be unique within the document. Writers MAY use globally unique identifiers (e.g., UUIDs) to avoid collisions when merging documents.

Identifiers are opaque strings — readers MUST NOT assume any particular format. Writers are free to use UUIDs, timestamps, sequential numbers, or any other scheme.

Identifiers MUST be stable across revisions. Editing a comment's content, status, or replies MUST NOT change its `id`. Deleting and re-creating a comment produces a new `id`.

Reply identifiers follow a different convention — see §2.5.

### 2.2 Comment Types

When present, `type` MUST be one of:

- `"comment"` — General comment (default)
- `"suggestion"` — Proposed change
- `"question"` — Request for clarification
- `"issue"` — Problem or concern
- `"praise"` — Positive feedback

Writers MAY omit `type`, in which case readers MUST treat it as `"comment"`. Readers encountering an unrecognized value for `type` SHOULD treat it as `"comment"`.

### 2.3 Target Object

The `target` object anchors the comment to specific text in the document.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `exact` | string | REQUIRED | The exact text being commented on |
| `prefix` | string | OPTIONAL | Text before the target for disambiguation |
| `suffix` | string | OPTIONAL | Text after the target for disambiguation |

`target.exact` MUST contain the text as it appears in the Markdown source.

This includes inline formatting (e.g., `**bold**`, `_italic_`, `` `code` ``), newlines, and any other Markdown syntax. Writers MUST NOT strip or normalize the text, except for the `--` escaping required by §1.2.

Writers SHOULD limit `prefix` and `suffix` to 50 characters. Readers MUST accept `prefix` and `suffix` values of any length.

### 2.4 Created Object

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `timestamp` | string | REQUIRED | ISO-8601 timestamp |
| `author` | string | OPTIONAL | Identifier of the comment author |

### 2.5 Reply Objects

Each element in the `replies` array MUST contain:

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `id` | string | REQUIRED | Reply identifier in the format `{commentId}\|{replyId}` |
| `content` | string | REQUIRED | The reply text |
| `created` | object | REQUIRED | Creation metadata (same schema as §2.4) |

Reply `id` values MUST use the format `{commentId}|{replyId}`, where `commentId` is the parent comment's `id` and `replyId` is unique within that comment. This makes reply IDs unique within the document and allows tools to identify the parent comment from the ID alone.

Replies are associated with their parent comment's target. Replies MUST NOT have their own `target` field. Replies SHOULD be ordered chronologically by `created.timestamp`.

## 3. Placement

Comments SHOULD be placed immediately after the block-level element (paragraph, heading, list item, code block) containing the target text.

When multiple comments target text within the same block element, they SHOULD be ordered by the position of their target within that block.

Readers MUST NOT parse comment blocks that appear inside fenced code blocks (`` ``` `` … `` ``` `` or `~~~` … `~~~`). Both backtick and tilde fences are defined by the CommonMark specification and MUST be handled. A closing fence MUST use the same character as the opening fence. Comment-like text in these regions is literal content, not structured comments. Writers MUST NOT place comments inside fenced code blocks.

## 4. Target Resolution

Readers MUST implement the following algorithm to resolve comment targets:

1. Search the document for occurrences of `target.exact`
2. If exactly one match is found, anchor the comment to that match
3. If multiple matches are found, disambiguate using `prefix` and `suffix` when provided:
   a. If `prefix` is provided, prefer matches where the text immediately preceding the match ends with `prefix`
   b. If `suffix` is provided, prefer matches where the text immediately following the match starts with `suffix`
   c. If both are provided, matches satisfying both conditions rank highest
4. If multiple matches remain, readers MAY apply additional heuristics (e.g., proximity to the comment's position in the source) to select the best match
5. If multiple matches still remain, select the first occurrence
6. If no match is found, the comment is "unanchored" — readers MUST store it but SHOULD NOT render a highlight

## 5. Comment Lifecycle

Comments have three statuses:

- **`"open"`** — Active comment. Readers SHOULD highlight the target text and display the comment. This is the default when `status` is omitted.
- **`"resolved"`** — Addressed/completed. The comment remains in the file. Readers SHOULD visually de-emphasize resolved comments (e.g., muted highlight, checkmark indicator) but SHOULD still make them accessible.
- **`"archived"`** — Hidden. The comment remains in the file for historical record. Readers SHOULD NOT display archived comments unless the user explicitly requests them.

Deleting a comment removes the entire HTML comment block from the Markdown. Deletion is distinct from archiving — deleted comments leave no trace in the file.

When changing a comment's status from the default, writers MUST include the `status` field explicitly. Readers encountering an unrecognized value for `status` SHOULD treat it as `"open"`.

## 6. Compatibility

This format is designed to be:

1. **Compatible with standard Markdown parsers**: Structured comments are valid HTML comments and will be ignored by parsers that do not implement this specification
2. **Backward compatible**: Documents containing structured comments render correctly in any Markdown viewer
3. **Forward compatible**: Readers MUST ignore unrecognized fields, allowing the schema to be extended without breaking existing implementations

## 7. Example

```markdown
This paragraph contains text that has been reviewed.

<!-- comment
{
  "id": "a1b2c3d4",
  "type": "issue",
  "target": {
    "exact": "text that has been reviewed",
    "prefix": "This paragraph contains ",
    "suffix": "."
  },
  "content": "This claim needs a citation.",
  "reasoning": "The statement is presented as fact but no source is provided.",
  "created": {
    "timestamp": "2025-02-09T12:00:00Z",
    "author": "reviewer-1"
  },
  "replies": [
    {
      "id": "a1b2c3d4|e5f6g7h8",
      "content": "Added a reference to the 2024 study.",
      "created": {
        "timestamp": "2025-02-09T13:00:00Z",
        "author": "author-1"
      }
    }
  ]
}
-->
```
