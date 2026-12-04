# Markdown Comments

A portable, editor-agnostic format for embedding structured review comments directly in Markdown documents.

Markdown is everywhere, in design documents, READMEs, runbooks, and specifications, but there is no standard way to leave a review comment on a Markdown file without leaving the file. Feedback ends up in a separate document or review tool, detached from the content it describes.

Markdown Comments stores annotations as HTML comments containing JSON, so they travel with the document and stay invisible to any renderer that does not implement the format.

```markdown
This is some **reviewed text**.

<!-- comment
{
  "id": "a1b2c3d4",
  "type": "suggestion",
  "target": { "exact": "reviewed text" },
  "content": "Consider a more specific noun here.",
  "created": { "timestamp": "2026-01-01T00:00:00Z", "author": "alice" },
  "status": "open"
}
-->
```

Because comments are plain HTML comments, a document carrying them renders normally in GitHub, in any static site generator, and in any Markdown editor, whether or not that tool knows the format exists.

## What is in this repository

| Path | What it is |
|---|---|
| [`spec/`](spec/) | The format specification and the shared conformance corpus. This is the primary artifact. |
| [`packages/core/`](packages/core/) | `@markdown-comments/core`, the TypeScript reference implementation, published to npm. |
| [`editors/vscode/`](editors/vscode/) | The VS Code extension, built on the core library. |
| [`editors/obsidian/`](editors/obsidian/) | The Obsidian plugin, built on the core library. |
| [`editors/typora/`](editors/typora/) | The Typora plugin, built on the core library. |
| [`tools/validate-py/`](tools/validate-py/) | The reference validator, which checks a document against the specification. |
| [`skills/markdown-comments/`](skills/markdown-comments/) | An agent skill that teaches an AI coding agent to read and write the format. |

## Status

Pre-release. The specification is at version 1.0 and the conformance corpus is stable, but the packaging and distribution of each component is still being set up, so nothing is published to a public registry yet.

## Using the format

The specification is the place to start, and [`spec/markdown-comments-1.0.md`](spec/markdown-comments-1.0.md) is normative. If you are implementing the format in a new language, validate your implementation against the corpus in [`spec/conformance/`](spec/conformance/) rather than writing fixtures of your own, so that every implementation agrees on the same edge cases.

To check a document by hand:

```bash
python3 tools/validate-py/validate-comments.py path/to/document.md
```

## Building

The TypeScript packages use [pnpm](https://pnpm.io) workspaces. The version of pnpm is pinned in the root `package.json`, so enable it through your usual package-manager setup rather than installing a version by hand.

```bash
pnpm install
pnpm build
pnpm test
```

Each component builds with the native tooling of its own language, and there is no repository-wide build system. That is deliberate, because the components are independent apart from sharing the core library, and it means a future plugin written in Rust or Kotlin can use its own toolchain without anything else changing.

The root `package.json` overrides two transitive development dependencies to versions with security fixes, because the packages that pull them in still require vulnerable versions. `@vscode/test-cli` 0.0.15 requires `mocha` 11, which requires `serialize-javascript` 6, so `mocha` 11 gets `serialize-javascript` 7.1.3. Remove that override once `@vscode/test-cli` accepts `mocha` 12. `obsidian` 1.13 pins `moment` 2.29.4, so it gets 2.31.0. The `obsidian` releases that fix this also require newer CodeMirror versions than the Obsidian plugin builds against, so remove that override when the plugin moves to one of them.

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to propose a change, and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for the standards expected of participants.

## Getting help

Open an issue in this repository. For anything that looks like a security problem, follow the reporting instructions in [CONTRIBUTING.md](CONTRIBUTING.md) rather than opening a public issue.

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
