# Design Notes

Non-normative rationale behind key decisions in the Markdown Comments specification. For the normative spec, see [markdown-comments-1.0.md](markdown-comments-1.0.md).

## Why Text-Based Targeting Instead of Line/Character Numbers

Line and character offsets are brittle in plain text formats. Adding a single line at the top of a document invalidates every comment's position. Renaming a heading, reflowing a paragraph, or merging two documents all break positional anchors silently — the comment attaches to the wrong text with no indication that anything went wrong.

Text-based targeting (`target.exact`) is resilient to these changes. A comment on "the quick brown fox" survives insertions, deletions, and reordering as long as the target text still exists. When the target text appears multiple times, `prefix` and `suffix` disambiguate. When the text is edited beyond recognition, the comment becomes explicitly "unanchored" — a visible signal that something needs attention, rather than a silent misattachment.

The tradeoff is that readers must search the document for matches rather than jumping to a position. For typical documents (hundreds of paragraphs, dozens of comments), this is fast. For very large documents, implementations may index target text for performance.

## Why Placement Is SHOULD, Not MUST

The spec recommends placing comments after the block element containing their target text, but does not require it. Strict placement breaks in common scenarios:

- Manual editing: users may place comments wherever is convenient
- Tools that append comments at the end of the file
- Copy-paste between documents
- Document restructuring that moves paragraphs but not their comments

Because target resolution (§4) uses text matching rather than positional proximity, comments work regardless of where they appear in the file. Readers MAY use proximity as a disambiguation heuristic (§4 step 4), but MUST NOT depend on it.

## Why `|` as the Reply ID Separator

Reply IDs use the format `{commentId}|{replyId}`. The `|` character was chosen because:

- Not present in UUIDs, timestamps, or other common ID formats — self-disambiguating
- Not special in JSON, HTML comments, or Markdown syntax
- Visually distinct as a hierarchy separator
- Allows tools to identify a reply's parent comment from the ID alone, without parsing the nested JSON structure

This is particularly valuable for AI workflows where an LLM reads a flat list of IDs and needs to understand thread structure without traversing the comment tree.

## Why the `x-` Extension Mechanism

The `x-{toolname}-{field}` convention (§2.1.1) allows implementations to add custom fields without risk of collision with future spec versions or other tools. This follows the pattern established by OpenAPI and HTTP headers, with the addition of a namespace segment to prevent collisions between implementations.

The namespace is a SHOULD rather than MUST to keep the barrier low for experimentation, while encouraging good hygiene for production use.

## Block-Level and Rendered Content Targeting

The spec targets text as it appears in the Markdown source. For block elements like code blocks, mermaid diagrams, and math expressions, `target.exact` contains the source text. This means comments anchor to the source, not the rendered output.

Coordinate-based targeting of rendered content (e.g., clicking a specific node in a mermaid diagram) is not currently supported. This is a known gap — implementations that need this capability could use `x-` extension fields to store coordinates alongside the text-based target.
