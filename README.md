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
| [`packages/core/`](packages/core/) | `@markdown-comments/core`, the TypeScript reference implementation. It isn't published to npm yet. |
| [`editors/vscode/`](editors/vscode/) | The VS Code extension, built on the core library. |
| [`editors/obsidian/`](editors/obsidian/) | The Obsidian plugin, built on the core library. |
| [`editors/typora/`](editors/typora/) | The Typora plugin, built on the core library. |
| [`tools/validate-py/`](tools/validate-py/) | The reference validator, which checks a document against the specification. |
| [`skills/markdown-comments/`](skills/markdown-comments/) | An agent skill that teaches an AI coding agent to read and write the format. |

## Status

The format, the core library, and the editor plugins are at version 1.0, and their source is public in this repository. The conformance corpus is stable, and each package's exact version is in its `package.json`.

None of the packages is in a registry yet. The core library isn't on npm, and the VS Code extension isn't on the VS Code Marketplace or Open VSX. The Obsidian plugin isn't in Obsidian's community plugin list, and the Typora plugin isn't in the plugin list of the typora-community-plugin framework. There are no GitHub Releases or tags yet either.

For now, build the component you want from source:

- For the core library, follow [Developing](packages/core/README.md#developing) in its README.
- For the VS Code extension, follow [Building from source](editors/vscode/README.md#building-from-source) in its README, which ends by installing the `.vsix` file into VS Code.
- For the Obsidian plugin, follow [Installing the build under test](editors/obsidian/TESTING.md#installing-the-build-under-test) in its testing guide, which builds the plugin and unpacks `build/plugin.zip` into a vault's plugins folder.
- For the Typora plugin, install the [typora-community-plugin](https://github.com/typora-community-plugin/typora-community-plugin) framework first, because Typora loads this plugin only through that framework and Typora on its own loads nothing from the test vault. Next, run the commands under [Building](#building) below, which write the plugin into `editors/typora/plugin/`. Then run `node editors/typora/scripts/install-dev.js`, which copies that build into the plugin's test vault, and open `editors/typora/test/vault` in Typora. The comment at the top of [`install-dev.js`](editors/typora/scripts/install-dev.js) explains how the framework loads it, and the repository has no other Typora install instructions yet.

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

The root `package.json` overrides some transitive development dependencies to versions with security fixes, because the packages that pull them in still require vulnerable versions and have no newer release that fixes them. Each override pins the lowest fixed version, and each one names the version range of the parent that it applies to, so it stops applying when that parent moves outside that range. For `mocha`, `@vscode/vsce`, `archiver-utils` and `test-exclude` the range is one major version. For `@vscode/test-cli` it is the single release 0.0.15, and for `obsidian` it is 1.13. When a parent moves outside its range, run `pnpm audit` to see whether the new version still needs the override.

- `mocha` 11 gets `serialize-javascript` 7.1.3, `glob` 14.0.6, `minimatch` 11.0.8 and `diff` 8.0.3. `@vscode/test-cli` 0.0.15 still requires `mocha` 11, so remove these overrides once `@vscode/test-cli` accepts a `mocha` release that depends on fixed versions of them. `mocha` 12 accepts fixed versions of `serialize-javascript` and `diff`, but it still requires `glob` 13 and `minimatch` 10, and neither of those majors has a fixed release.
- `@vscode/test-cli` 0.0.15 gets `glob` 14.0.6 and `minimatch` 11.0.8, and so does `test-exclude` 8, which `@vscode/test-cli` reaches through `c8`. `@vscode/vsce` 4 gets `minimatch` 11.0.8. Remove each of these overrides once that package depends on `glob` 14.0.6 and `minimatch` 11.0.8 or later.
- `archiver-utils` 5 gets `glob` 14.0.6. The Obsidian plugin reaches it through `npm-build-zip`, which requires `archiver` 7. `archiver` 8 no longer uses `archiver-utils`, so remove this override once `npm-build-zip` moves to `archiver` 8.
- `obsidian` 1.13 pins `moment` 2.29.4, so it gets 2.31.0. The `obsidian` releases that fix this also require newer CodeMirror versions than the Obsidian plugin builds against, so remove that override when the plugin moves to one of them.

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to propose a change, and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for the standards expected of participants.

## Getting help

Open an issue in this repository. For anything that looks like a security problem, follow the reporting instructions in [CONTRIBUTING.md](CONTRIBUTING.md) rather than opening a public issue.

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
