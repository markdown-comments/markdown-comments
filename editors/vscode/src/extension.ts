// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import * as crypto from 'crypto'
import * as vscode from 'vscode'
import {
  resolveTargets,
  addComment,
  addReply,
  updateComment,
  deleteComment,
  CommentStore,
} from '@markdown-comments/core'
import type { CommentData, ParsedComment, ResolvedTarget, TargetData } from '@markdown-comments/core'
import { buildTarget } from './target-builder'
import { resolveEditor, isSameDocument, computeMinimalDiff, mapCommentsForWebview, commentBlocksOverlapRange, countByStatus } from './extension-utils'
import { promptForAuthorNameSafely } from './author-prompt'
import type { WebviewMessage } from './protocol/messages'
import { isWebviewMessage } from './protocol/messages'
import { findBlockEnd } from './block-boundary'
import { DecorationManager } from './editor/decoration-manager'
import { CommentHoverProvider } from './editor/hover-provider'
import { navigateToComment } from './editor/comment-navigator'

const DEBOUNCE_MS = 500
const NONCE_LENGTH = 32
const FOLD_DELAY_INITIAL = 500
const FOLD_DELAY_SWITCH = 300
const VALID_COMMENT_TYPES = ['comment', 'suggestion', 'question', 'issue', 'praise'] as const
type ValidCommentType = (typeof VALID_COMMENT_TYPES)[number]
function isValidCommentType(s: string): s is ValidCommentType {
  return (VALID_COMMENT_TYPES as readonly string[]).includes(s)
}

let panel: vscode.WebviewPanel | undefined
let debounceTimer: ReturnType<typeof setTimeout> | undefined

export function activate(context: vscode.ExtensionContext): void {
  const log = vscode.window.createOutputChannel('Markdown Comments')
  log.appendLine('Activating Markdown Comments extension...')

  // Read user configuration
  /**
   * Show the one-time author-name prompt. The gate itself lives in author-prompt.ts so it
   * can be unit tested; only the notification needs the editor API. Failures are logged
   * to the output channel rather than rejected.
   */
  const promptForAuthorName = (): Promise<boolean> =>
    promptForAuthorNameSafely(
      userConfig.authorName,
      context.globalState,
      async (msg) => {
        const openSettings = 'Open Settings'
        const choice = await vscode.window.showInformationMessage(msg, openSettings)
        if (choice === openSettings) {
          await vscode.commands.executeCommand(
            'workbench.action.openSettings',
            'markdownComments.authorName',
          )
        }
      },
      (msg) => log.appendLine(msg),
    )

  const readConfig = (): { authorName: string; showResolved: boolean; showArchived: boolean; gutterIcons: boolean } => {
    const cfg = vscode.workspace.getConfiguration('markdownComments')
    return {
      authorName: cfg.get<string>('authorName', ''),
      showResolved: cfg.get<boolean>('showResolved', true),
      showArchived: cfg.get<boolean>('showArchived', false),
      gutterIcons: cfg.get<boolean>('gutterIcons', true),
    }
  }
  let userConfig = readConfig()

  const decorationManager = new DecorationManager(context.extensionUri, log, userConfig.gutterIcons)
  const flashDecorationType = vscode.window.createTextEditorDecorationType({
    backgroundColor: 'rgba(255, 200, 50, 0.5)',
    isWholeLine: false,
  })
  const hoverProvider = new CommentHoverProvider()
  const store = new CommentStore()

  // Status bar item — shows open/resolved comment counts
  const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left)
  statusBarItem.command = 'markdownComments.openPanel'
  context.subscriptions.push(statusBarItem)

  let currentComments: ParsedComment[] = []
  let currentResolved = new Map<string, ResolvedTarget>()
  let pendingTarget: { target: TargetData; selectionOffset: number; documentUri: vscode.Uri } | undefined
  let lastMarkdownEditor: vscode.TextEditor | undefined
  let pendingFocusId: string | undefined

  const refresh = (editor: vscode.TextEditor) => {
    if (editor.document.languageId !== 'markdown') return
    lastMarkdownEditor = editor
    try {
      const text = editor.document.getText()
      store.refresh(text)
      currentComments = store.getComments()
      currentResolved = resolveTargets(currentComments, text)
      decorationManager.update(editor, currentComments, currentResolved, userConfig.showResolved)
      hoverProvider.updateData(currentComments, currentResolved, userConfig.showResolved)
      updatePanel()
      updateStatusBar()
    } catch (e) {
      log.appendLine(`Error in refresh: ${e}`)
    }
  }

  const refreshResolveOnly = (editor: vscode.TextEditor) => {
    if (editor.document.languageId !== 'markdown') return
    try {
      const text = editor.document.getText()
      currentResolved = resolveTargets(currentComments, text)
      decorationManager.update(editor, currentComments, currentResolved, userConfig.showResolved)
      hoverProvider.updateData(currentComments, currentResolved, userConfig.showResolved)
      updatePanel()
      updateStatusBar()
    } catch (e) {
      log.appendLine(`Error in refreshResolveOnly: ${e}`)
    }
  }

  const changesOverlapCommentBlocks = (event: vscode.TextDocumentChangeEvent): boolean => {
    if (currentComments.length === 0) return false
    for (const change of event.contentChanges) {
      const changeStart = event.document.offsetAt(change.range.start)
      const changeEnd = changeStart + change.rangeLength
      if (commentBlocksOverlapRange(currentComments, changeStart, changeEnd)) return true
    }
    return false
  }

  const debouncedRefresh = (editor: vscode.TextEditor, event?: vscode.TextDocumentChangeEvent) => {
    if (debounceTimer) clearTimeout(debounceTimer)
    debounceTimer = setTimeout(() => {
      if (event && !changesOverlapCommentBlocks(event)) {
        refreshResolveOnly(editor)
      } else {
        refresh(editor)
      }
    }, DEBOUNCE_MS)
  }

  const updatePanel = () => {
    if (!panel) return
    try {
      const payload = mapCommentsForWebview(currentComments, currentResolved, pendingTarget?.target.exact)
      panel.webview.postMessage({ type: 'comments:update', ...payload })
    } catch { /* panel disposed */ }
  }

  // Update status bar with comment counts
  const updateStatusBar = () => {
    const { open, resolved } = countByStatus(currentComments)
    statusBarItem.text = `💬 ${open} open · ${resolved} resolved`
    statusBarItem.tooltip = 'Open Comments Panel'
  }

  const applyEdit = async (
    editor: vscode.TextEditor,
    oldText: string,
    newText: string,
  ): Promise<boolean> => {
    const { start, oldEnd, newEnd } = computeMinimalDiff(oldText, newText)
    if (start === oldEnd && start === newEnd) return true
    const range = new vscode.Range(
      editor.document.positionAt(start),
      editor.document.positionAt(oldEnd),
    )
    const replacement = newText.substring(start, newEnd)
    const success = await editor.edit(editBuilder => {
      editBuilder.replace(range, replacement)
    })
    if (success) refresh(editor)
    return success
  }

  const findCommentAtCursor = (
    editor: vscode.TextEditor,
  ): ParsedComment | undefined => {
    const offset = editor.document.offsetAt(editor.selection.active)
    for (const comment of currentComments) {
      const target = currentResolved.get(comment.data.id)
      if (target && offset >= target.sourceOffset && offset < target.sourceOffset + target.sourceLength) {
        return comment
      }
    }
    return undefined
  }

  const withCommentMutation = async (
    commentId: string | undefined,
    mutate: (text: string, id: string) => string,
    verb: string,
  ) => {
    const editor = resolveEditor(vscode.window.activeTextEditor, lastMarkdownEditor)
    if (!editor || editor.document.languageId !== 'markdown') return
    let id = commentId
    if (!id) {
      const comment = findCommentAtCursor(editor)
      if (!comment) {
        vscode.window.showWarningMessage(`Place cursor on a comment to ${verb} it.`)
        return
      }
      id = comment.data.id
    }
    const rawText = editor.document.getText()
    const newText = mutate(rawText, id)
    if (newText === rawText) return
    const success = await applyEdit(editor, rawText, newText)
    if (!success) {
      vscode.window.showErrorMessage('Failed to update document.')
      return
    }
    // Only dismiss hover if the editor has focus (not when action comes from sidebar)
    if (vscode.window.activeTextEditor === editor) {
      await vscode.commands.executeCommand('editor.action.hideHover').then(() => {}, () => {})
    }
  }

  const foldCommentBlocks = async (editor: vscode.TextEditor) => {
    const text = editor.document.getText()
    const regex = /<!-- comment\n/g
    let match: RegExpExecArray | null
    const foldLines: number[] = []
    while ((match = regex.exec(text)) !== null) {
      foldLines.push(editor.document.positionAt(match.index).line)
    }
    if (foldLines.length === 0) return
    await vscode.commands.executeCommand('editor.fold', {
      selectionLines: foldLines,
      levels: 1,
    })
  }

  const handleWebviewMessage = async (msg: WebviewMessage): Promise<void> => {
    // Cancelling needs no editor, so it is handled before the editor lookup.
    if (msg.type === 'comment:cancel') {
      pendingTarget = undefined
      return
    }

    const editor = resolveEditor(vscode.window.activeTextEditor, lastMarkdownEditor) as vscode.TextEditor | undefined
    if (!editor || editor.document.languageId !== 'markdown') return

    switch (msg.type) {
    case 'ready': {
      // Include pending focus ID in the update so webview can apply it after rendering
      const payload = mapCommentsForWebview(currentComments, currentResolved, pendingTarget?.target.exact)
      const focusId = pendingFocusId
      pendingFocusId = undefined
      panel?.webview.postMessage({ type: 'comments:update', ...payload, ...(focusId ? { focusCommentId: focusId } : {}) })
      break
    }

    case 'comment:create': {
      if (!pendingTarget) {
        vscode.window.showWarningMessage('Select text in the editor first, then add a comment.')
        return
      }
      if (typeof msg.content !== 'string' || !msg.content.trim()) return
      if (!isSameDocument(pendingTarget.documentUri, editor.document.uri)) {
        const startedIn = vscode.workspace.asRelativePath(pendingTarget.documentUri)
        const current = vscode.workspace.asRelativePath(editor.document.uri)
        pendingTarget = undefined
        vscode.window.showWarningMessage(
          `This comment belongs to ${startedIn}, so it was not added to ${current}. Select the text in ${startedIn} again to add it.`,
        )
        return
      }
      const { target, selectionOffset } = pendingTarget
      pendingTarget = undefined
      const rawText = editor.document.getText()
      const afterBlockOffset = findBlockEnd(rawText, selectionOffset)
      const comment: CommentData = {
        id: crypto.randomUUID(),
        type: isValidCommentType(msg.commentType) ? msg.commentType : 'comment',
        target,
        content: msg.content,
        reasoning: msg.reasoning,
        created: { timestamp: new Date().toISOString(), author: userConfig.authorName || undefined },
      }
      void promptForAuthorName()
      const newText = addComment(rawText, comment, afterBlockOffset)
      const success = await applyEdit(editor, rawText, newText)
      if (success) {
        // Fold the newly added comment block.
        // editor.fold requires activeTextEditor. When the webview panel has
        // focus, the fold is deferred to onDidChangeActiveTextEditor which
        // fires when the user returns to the editor.
        if (vscode.window.activeTextEditor === editor) {
          const newDocText = editor.document.getText()
          const idPos = newDocText.indexOf(comment.id)
          if (idPos >= 0) {
            const blockStart = newDocText.lastIndexOf('<!-- comment\n', idPos)
            if (blockStart >= 0) {
              const foldLine = editor.document.positionAt(blockStart).line
              await vscode.commands.executeCommand('editor.fold', { selectionLines: [foldLine], levels: 1 }).then(() => {}, () => {})
            }
          }
        }
        panel?.webview.postMessage({ type: 'comments:focus', commentId: comment.id })
      }
      break
    }

    case 'comment:reply': {
      if (typeof msg.content !== 'string' || !msg.content.trim()) return
      const rawText = editor.document.getText()
      const reply = {
        id: crypto.randomUUID(),
        content: msg.content,
        created: { timestamp: new Date().toISOString(), author: userConfig.authorName || undefined },
      }
      void promptForAuthorName()
      const newText = addReply(rawText, msg.commentId, reply)
      if (newText !== rawText) await applyEdit(editor, rawText, newText)
      break
    }

    case 'comment:resolve':
      await withCommentMutation(msg.commentId, (text, id) => updateComment(text, id, { status: 'resolved' }), 'resolve')
      break

    case 'comment:unresolve':
      await withCommentMutation(msg.commentId, (text, id) => updateComment(text, id, { status: 'open' }), 'unresolve')
      break

    case 'comment:archive':
      await withCommentMutation(msg.commentId, (text, id) => updateComment(text, id, { status: 'archived' }), 'archive')
      break

    case 'comment:delete': {
      const rawText = editor.document.getText()
      const newText = deleteComment(rawText, msg.commentId)
      if (newText !== rawText) await applyEdit(editor, rawText, newText)
      break
    }

    case 'comment:edit':
      await withCommentMutation(msg.commentId, (text, id) =>
        updateComment(text, id, {
          content: msg.content,
          reasoning: msg.reasoning,
          ...(msg.commentType && isValidCommentType(msg.commentType) ? { type: msg.commentType } : {}),
        }), 'edit')
      break

    case 'comment:navigate': {
      const resolved = currentResolved.get(msg.commentId)
      if (!resolved) return
      const startPos = editor.document.positionAt(resolved.sourceOffset)
      const endPos = editor.document.positionAt(resolved.sourceOffset + resolved.sourceLength)
      const range = new vscode.Range(startPos, endPos)
      editor.revealRange(range, vscode.TextEditorRevealType.InCenter)
      editor.setDecorations(flashDecorationType, [range])
      setTimeout(() => editor.setDecorations(flashDecorationType, []), 6000)
      break
    }

    case 'reply:delete': {
      const comment = currentComments.find(c => c.data.id === msg.commentId)
      if (!comment?.data.replies) break
      const updatedReplies = comment.data.replies.filter(r => r.id !== msg.replyId)
      await withCommentMutation(msg.commentId, (text, id) => updateComment(text, id, { replies: updatedReplies }), 'delete reply')
      break
    }

    case 'reply:edit': {
      const comment = currentComments.find(c => c.data.id === msg.commentId)
      if (!comment?.data.replies) break
      const updatedReplies = comment.data.replies.map(r =>
        r.id === msg.replyId ? { ...r, content: msg.content } : r
      )
      await withCommentMutation(msg.commentId, (text, id) => updateComment(text, id, { replies: updatedReplies }), 'edit reply')
      break
    }
    }
  }

  // Internal test command — only registered in development/test mode
  if (context.extensionMode !== vscode.ExtensionMode.Production) {
    context.subscriptions.push(
      vscode.commands.registerCommand('_markdownComments.handleMessage', async (msg: unknown) => {
        if (!isWebviewMessage(msg)) return
        await handleWebviewMessage(msg)
      }),
    )
  }

  // Initial refresh
  if (vscode.window.activeTextEditor) {
    log.appendLine('Active editor found at activation — refreshing immediately')
    if (vscode.window.activeTextEditor.document.languageId === 'markdown') statusBarItem.show()
    refresh(vscode.window.activeTextEditor)
    const editor = vscode.window.activeTextEditor
    setTimeout(() => { foldCommentBlocks(editor).catch(() => {}) }, FOLD_DELAY_INITIAL)
  } else {
    // Cold start: editor may not be ready yet — wait for it
    log.appendLine('No active editor at activation — waiting for one')
    const disposable = vscode.window.onDidChangeActiveTextEditor(editor => {
      if (editor && editor.document.languageId === 'markdown') {
        log.appendLine(`Editor became available: ${editor.document.uri.fsPath}`)
        disposable.dispose()
        statusBarItem.show()
        refresh(editor)
        setTimeout(() => { foldCommentBlocks(editor).catch(() => {}) }, FOLD_DELAY_INITIAL)
      }
    })
    context.subscriptions.push(disposable)
  }

  // Register hover provider
  context.subscriptions.push(
    vscode.languages.registerHoverProvider('markdown', hoverProvider),
  )

  // Register folding range provider to collapse comment blocks
  context.subscriptions.push(
    vscode.languages.registerFoldingRangeProvider('markdown', {
      provideFoldingRanges(document: vscode.TextDocument): vscode.FoldingRange[] {
        const ranges: vscode.FoldingRange[] = []
        const text = document.getText()
        const regex = /<!-- comment\n/g
        let match: RegExpExecArray | null
        while ((match = regex.exec(text)) !== null) {
          const startLine = document.positionAt(match.index).line
          const endIdx = text.indexOf('-->', match.index)
          if (endIdx !== -1) {
            const endLine = document.positionAt(endIdx + 3).line
            if (endLine > startLine) {
              ranges.push(new vscode.FoldingRange(startLine, endLine, vscode.FoldingRangeKind.Comment))
            }
          }
        }
        return ranges
      },
    }),
  )

  // Document listeners
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(editor => {
      if (editor && editor.document.languageId === 'markdown') {
        statusBarItem.show()
        refresh(editor)
        setTimeout(() => { foldCommentBlocks(editor).catch(() => {}) }, FOLD_DELAY_SWITCH)
      } else {
        statusBarItem.hide()
      }
    }),
    vscode.workspace.onDidChangeTextDocument(event => {
      const editor = vscode.window.activeTextEditor
      if (editor && event.document === editor.document && editor.document.languageId === 'markdown') {
        debouncedRefresh(editor, event)
      }
    }),
    vscode.workspace.onDidSaveTextDocument(doc => {
      const editor = vscode.window.activeTextEditor
      if (editor && doc === editor.document && editor.document.languageId === 'markdown') {
        if (debounceTimer) clearTimeout(debounceTimer)
        refresh(editor)
      }
    }),
    // Re-read config on settings change and notify webview
    vscode.workspace.onDidChangeConfiguration(e => {
      if (!e.affectsConfiguration('markdownComments')) return
      const prevGutterIcons = userConfig.gutterIcons
      userConfig = readConfig()
      log.appendLine('Configuration changed — reapplying settings')
      if (prevGutterIcons !== userConfig.gutterIcons) {
        decorationManager.rebuild(userConfig.gutterIcons)
      }
      if (panel) {
        panel.webview.postMessage({ type: 'config:update', config: { showArchived: userConfig.showArchived } }).then(() => {}, () => {})
      }
      const editor = vscode.window.activeTextEditor
      if (editor && editor.document.languageId === 'markdown') refresh(editor)
    }),
  )

  // Add Comment command — opens sidebar with create form
  context.subscriptions.push(
    vscode.commands.registerCommand('markdownComments.addComment', async () => {
      const editor = vscode.window.activeTextEditor
      if (!editor || editor.document.languageId !== 'markdown') return
      if (editor.selection.isEmpty) {
        vscode.window.showWarningMessage('Select text to comment on.')
        return
      }

      const rawText = editor.document.getText()
      const selStart = editor.document.offsetAt(editor.selection.start)
      const selEnd = editor.document.offsetAt(editor.selection.end)
      pendingTarget = {
        target: buildTarget(rawText, selStart, selEnd),
        selectionOffset: selStart,
        documentUri: editor.document.uri,
      }

      await vscode.commands.executeCommand('markdownComments.openPanel')
      updatePanel()
    }),
  )

  // Resolve Comment command
  context.subscriptions.push(
    vscode.commands.registerCommand('markdownComments.resolveComment', (commentId?: string) =>
      withCommentMutation(commentId, (text, id) => updateComment(text, id, { status: 'resolved' }), 'resolve'),
    ),
  )

  // Unresolve Comment command
  context.subscriptions.push(
    vscode.commands.registerCommand('markdownComments.unresolveComment', (commentId?: string) =>
      withCommentMutation(commentId, (text, id) => updateComment(text, id, { status: 'open' }), 'unresolve'),
    ),
  )

  // Delete Comment command
  context.subscriptions.push(
    vscode.commands.registerCommand('markdownComments.deleteComment', async (commentId?: string) => {
      const editor = vscode.window.activeTextEditor
      if (!editor || editor.document.languageId !== 'markdown') return
      let id = commentId
      if (!id) {
        const comment = findCommentAtCursor(editor)
        if (!comment) {
          vscode.window.showWarningMessage('Place cursor on a comment to delete it.')
          return
        }
        id = comment.data.id
      }
      const confirm = await vscode.window.showWarningMessage(
        'Delete this comment?',
        { modal: true },
        'Delete',
      )
      if (confirm !== 'Delete') return
      await withCommentMutation(id, (text, cid) => deleteComment(text, cid), 'delete')
    }),
  )

  // Navigation commands
  context.subscriptions.push(
    vscode.commands.registerCommand('markdownComments.nextComment', () => {
      const editor = vscode.window.activeTextEditor
      if (editor) navigateToComment(editor, currentResolved, 'next')
    }),
    vscode.commands.registerCommand('markdownComments.previousComment', () => {
      const editor = vscode.window.activeTextEditor
      if (editor) navigateToComment(editor, currentResolved, 'previous')
    }),
  )

  // Toggle resolved visibility
  context.subscriptions.push(
    vscode.commands.registerCommand('markdownComments.toggleResolvedVisibility', async () => {
      const newValue = !userConfig.showResolved
      await vscode.workspace.getConfiguration('markdownComments').update('showResolved', newValue, vscode.ConfigurationTarget.Global)
      vscode.window.showInformationMessage(
        newValue ? 'Resolved comments visible' : 'Resolved comments hidden',
      )
    }),
  )

  // Focus Comment in Panel command
  context.subscriptions.push(
    vscode.commands.registerCommand('markdownComments.focusComment', async (commentId?: string) => {
      if (!commentId) return
      const panelWasOpen = !!panel
      pendingFocusId = commentId
      await vscode.commands.executeCommand('markdownComments.openPanel')
      // If panel was already open, ready won't fire again — send focus directly
      if (panelWasOpen && panel) {
        panel.webview.postMessage({ type: 'comments:focus', commentId })
        pendingFocusId = undefined
      }
      // If panel was just created, pendingFocusId will be picked up by the ready handler
    }),
  )

  // Open Panel command
  context.subscriptions.push(
    vscode.commands.registerCommand('markdownComments.openPanel', () => {
      if (panel) {
        panel.reveal(vscode.ViewColumn.Beside, true)
        return
      }
      panel = vscode.window.createWebviewPanel(
        'markdownComments',
        'Comments',
        { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
        {
          enableScripts: true,
          retainContextWhenHidden: true,
          localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'dist')],
        },
      )

      panel.webview.onDidReceiveMessage(async (msg: unknown) => {
        if (!isWebviewMessage(msg)) {
          log.appendLine(`Unknown webview message: ${JSON.stringify(msg)}`)
          return
        }
        try {
          await handleWebviewMessage(msg)
        } catch (e) {
          log.appendLine(`Error handling webview message ${msg.type}: ${e}`)
          vscode.window.showErrorMessage(`Comment operation failed: ${e}`)
        }
      })
      panel.webview.html = getWebviewHtml(panel.webview, context.extensionUri)
      panel.onDidDispose(() => {
        panel = undefined
      })
    }),
  )

  // Cleanup
  context.subscriptions.push({ dispose: () => decorationManager.dispose() })
  context.subscriptions.push({ dispose: () => flashDecorationType.dispose() })
  context.subscriptions.push(log)
}

export function deactivate(): void {
  if (debounceTimer) clearTimeout(debounceTimer)
}

function getNonce(): string {
  return crypto.randomBytes(NONCE_LENGTH).toString('hex').substring(0, NONCE_LENGTH)
}

function getWebviewHtml(webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'dist', 'webview.js'))
  const nonce = getNonce()
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy"
    content="default-src 'none'; script-src 'nonce-${nonce}'; style-src ${webview.cspSource} 'nonce-${nonce}';">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Comments</title>
</head>
<body>
  <div id="root" data-nonce="${nonce}"></div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`
}
