# @markdown-comments/core

The TypeScript reference implementation of the [Markdown Comments](https://github.com/markdown-comments/markdown-comments/blob/main/spec/markdown-comments-1.0.md) format. It parses comments out of a Markdown document, writes new ones in, resolves each comment back to the text it annotates, and escapes payloads so that a comment cannot break the HTML comment that carries it.

This package is the platform the editor plugins in this repository are built on, and it is a separate package so that anyone can build their own integration on the same foundation rather than reimplementing the format.

## Installing

The package isn't published to npm yet, so `npm install @markdown-comments/core` doesn't work today. For now, build it from source in the [Markdown Comments repository](https://github.com/markdown-comments/markdown-comments) as described under [Developing](#developing).

The package is ESM-only and requires Node 22 or later. Bundlers targeting a browser or an Electron renderer can consume it directly, since it has no runtime dependencies and does not use any Node built-ins.

## Using it

```ts
import { parseComments, addComment, resolveTargets } from '@markdown-comments/core'

const markdown = await readFile('design.md', 'utf8')

// Read the comments already in a document.
const comments = parseComments(markdown)

// Work out which text each comment points at.
const resolved = resolveTargets(markdown, comments)

// Add a new one, placed after the block containing its target.
const updated = addComment(markdown, {
  id: 'a1b2c3d4',
  type: 'suggestion',
  target: { exact: 'reviewed text' },
  content: 'Consider a more specific noun here.',
  created: { timestamp: new Date().toISOString(), author: 'alice' },
}, offsetOfBlockEnd)
```

## What it exports

| Export | Purpose |
|---|---|
| `parseComments` | Read every comment out of a Markdown document. |
| `effectiveType`, `effectiveStatus` | Read a comment's `type` and `status` with the specification's defaults applied, so a missing or unrecognized value reads as `"comment"` and `"open"`. |
| `addComment`, `updateComment`, `deleteComment`, `addReply` | Write changes back into the document text. |
| `resolveTargets` | Anchor each comment to the text it annotates, reporting comments whose target no longer matches. |
| `CommentStore` | Keep parsed comments alongside a document while it is being edited. |
| `encodeDashes` | Escape `--` sequences so a payload cannot terminate its own HTML comment. |
| `getFencedCodeRanges`, `isInsideFencedCode` | Identify fenced code blocks, so comments are never written into one. |
| `segmentOverlaps` | Detect overlapping annotated ranges. |
| `CommentData`, `TargetData`, `CreatedData`, `ReplyData`, `ParsedComment`, `ResolvedTarget`, `Segment` | The types describing the format. |

Every function operates on document text and returns new text rather than mutating anything, so the caller stays in control of when a file is written.

## Developing

```bash
pnpm install
pnpm --filter @markdown-comments/core build
pnpm --filter @markdown-comments/core test
```

The tests run against the shared conformance fixtures in [`spec/conformance/`](https://github.com/markdown-comments/markdown-comments/tree/main/spec/conformance) rather than against fixtures of their own, so a change that makes this implementation disagree with the specification shows up as a test failure here.

## License

Apache-2.0. See [LICENSE](https://github.com/markdown-comments/markdown-comments/blob/main/packages/core/LICENSE) and [NOTICE](https://github.com/markdown-comments/markdown-comments/blob/main/packages/core/NOTICE).
