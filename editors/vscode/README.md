# Markdown Comments for VS Code

Markdown Comments lets you leave review comments on a Markdown file without leaving the file. You select some text, write a comment, and the extension stores it in the document itself as an HTML comment that holds JSON. The comment travels with the file through git, pull requests and copy and paste, and any renderer that ignores HTML comments, which includes GitHub and most static site generators, shows the document as if the comment weren't there.

A comment on the words "reviewed text" looks like this in the file:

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

The format is open and documented in the [Markdown Comments specification](https://github.com/markdown-comments/markdown-comments/blob/main/spec/markdown-comments-1.0.md). The same repository has plugins for Obsidian and Typora that read and write the same comments, so a document reviewed in one editor can be opened in another.

## Features

- The extension highlights the text that each comment points at. The colour depends on the comment's type, which is one of comment, suggestion, question, issue or praise. Resolved comments are drawn fainter, and archived comments aren't drawn at all.
- Lines with an open comment get an icon in the gutter, and every highlighted comment gets a mark in the scroll bar.
- Hovering over highlighted text shows the comment with its author, time, status, reasoning and number of replies. The hover has links to resolve or unresolve the comment, delete it, or open it in the panel.
- The Comments panel opens beside the editor. It lists the open comments, then the resolved ones, then the archived ones in a section that you can expand. From the panel you can reply, edit or delete a reply, edit a comment, resolve or reopen it, archive or unarchive it, delete it, and jump to the text it points at.
- When the text that a comment points at is deleted or changed, the comment stays in the file and moves to the panel's Unanchored section, which comes after the resolved comments.
- The status bar shows how many comments in the current file are open and how many are resolved. Clicking it opens the panel.
- The extension folds each comment block when it opens a file, so the JSON stays out of the way while you read.

## Getting started

1. Open a Markdown file.
2. Select the text you want to comment on, and run **Markdown Comments: Add Comment** from the Command Palette, or press `Cmd+Alt+C` on macOS or `Ctrl+Alt+C` on Windows and Linux.
3. In the panel, pick a type, write the comment, and optionally add your reasoning. Select **Add Comment**, or press `Cmd+Enter` or `Ctrl+Enter`.

The extension writes the comment block after the paragraph, heading, list item, blockquote, table or code block that holds your selection, and never inside a fenced code block. It does nothing until you open a Markdown file.

Comments carry the author name from the `markdownComments.authorName` setting. If the setting is empty the first time you add a comment, the extension shows a one-time notice with a button that opens the setting. Comments you write without a name are saved with no author.

## Commands

| Command | Default shortcut |
|---|---|
| Markdown Comments: Add Comment | `Cmd+Alt+C` / `Ctrl+Alt+C` |
| Markdown Comments: Resolve Comment | `Cmd+Alt+R` / `Ctrl+Alt+R` |
| Markdown Comments: Unresolve Comment | |
| Markdown Comments: Delete Comment | |
| Markdown Comments: Next Comment | `Cmd+Alt+]` / `Ctrl+Alt+]` |
| Markdown Comments: Previous Comment | `Cmd+Alt+[` / `Ctrl+Alt+[` |
| Markdown Comments: Toggle Resolved Visibility | |
| Markdown Comments: Open Comments Panel | |
| Markdown Comments: Focus Comment in Panel | |

The shortcuts work only in a Markdown editor. Resolve, Unresolve and Delete act on the comment under the cursor, and Delete asks for confirmation first. Next and Previous move the cursor to the next or previous commented text, and wrap around at the end of the file. Toggle Resolved Visibility flips the `markdownComments.showResolved` setting. Focus Comment in Panel is what the hover's Open in Panel link runs.

## Settings

| Setting | Default | Description |
|---|---|---|
| `markdownComments.authorName` | `""` | The author name written into the comments and replies you create. |
| `markdownComments.showResolved` | `true` | Highlight resolved comments in the editor and include them in hovers. The panel always lists them. |
| `markdownComments.showArchived` | `false` | Expand the Archived section of an open Comments panel. A panel that opens later starts with the section collapsed. |
| `markdownComments.gutterIcons` | `true` | Show the gutter icon next to lines with an open comment. |

## Requirements

The extension needs VS Code 1.123 or later. It makes no network requests. The only files it changes are the Markdown files that you comment on, and your user settings when you run Toggle Resolved Visibility.

## Building from source

The extension lives in the `editors/vscode` directory of the [Markdown Comments repository](https://github.com/markdown-comments/markdown-comments). The repository uses [pnpm](https://pnpm.io) workspaces and needs Node 24.11 or later.

```bash
pnpm install
pnpm build
cd editors/vscode
pnpm package
code --install-extension dist/markdown-comments-1.0.0.vsix
```

`pnpm package` writes the `.vsix` file into `dist/`, and its name carries the version from `package.json`.

## Feedback

Report a bug or ask for a feature in the repository's [issue tracker](https://github.com/markdown-comments/markdown-comments/issues). For anything that looks like a security problem, follow the instructions in [CONTRIBUTING.md](https://github.com/markdown-comments/markdown-comments/blob/main/CONTRIBUTING.md) rather than opening a public issue.

## License

Apache-2.0. See [LICENSE](https://github.com/markdown-comments/markdown-comments/blob/main/editors/vscode/LICENSE).
