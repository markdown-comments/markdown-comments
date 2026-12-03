// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import * as vscode from 'vscode'
import type { ParsedComment, ResolvedTarget } from '@markdown-comments/core'
import { effectiveStatus, effectiveType } from '@markdown-comments/core'
import { TYPE_ICONS } from '../shared/constants'

const HOVER_CONTENT_MAX_LEN = 200

function escapeMarkdown(text: string): string {
  return text.replace(/[\[\]()_*`~#>|!\\]/g, '\\$&')
}

export class CommentHoverProvider implements vscode.HoverProvider {
  private comments: ParsedComment[] = []
  private resolved = new Map<string, ResolvedTarget>()
  private showResolved = true

  updateData(comments: ParsedComment[], resolved: Map<string, ResolvedTarget>, showResolved: boolean): void {
    this.comments = comments
    this.resolved = resolved
    this.showResolved = showResolved
  }

  provideHover(
    document: vscode.TextDocument,
    position: vscode.Position,
  ): vscode.Hover | undefined {
    const offset = document.offsetAt(position)
    const hits: ParsedComment[] = []

    for (const comment of this.comments) {
      const target = this.resolved.get(comment.data.id)
      if (!target) continue
      const status = effectiveStatus(comment.data)
      if (status === 'archived') continue
      if (status === 'resolved' && !this.showResolved) continue
      if (offset >= target.sourceOffset && offset < target.sourceOffset + target.sourceLength) {
        hits.push(comment)
      }
    }

    if (hits.length === 0) return undefined

    const md = new vscode.MarkdownString('', true)
    md.isTrusted = { enabledCommands: ['markdownComments.resolveComment', 'markdownComments.unresolveComment', 'markdownComments.deleteComment', 'markdownComments.focusComment'] }
    md.supportHtml = false

    for (const comment of hits) {
      const data = comment.data
      const type = effectiveType(data)
      const icon = TYPE_ICONS[type] || '💬'
      const status = effectiveStatus(data)
      const author = data.created.author || 'unknown'
      const time = data.created.timestamp
        ? new Date(data.created.timestamp).toLocaleString()
        : ''

      md.appendMarkdown(`${icon} **${escapeMarkdown(type)}** \u00b7 ${escapeMarkdown(author)} \u00b7 ${time} \u00b7 _${escapeMarkdown(status)}_\n\n`)
      md.appendCodeblock(data.content.substring(0, HOVER_CONTENT_MAX_LEN), 'text')
      if (data.reasoning) {
        md.appendMarkdown('\n_Reasoning:_\n')
        md.appendCodeblock(data.reasoning.substring(0, HOVER_CONTENT_MAX_LEN), 'text')
      }
      if (data.replies && data.replies.length > 0) {
        md.appendMarkdown(`\n_${data.replies.length} ${data.replies.length === 1 ? 'reply' : 'replies'}_\n`)
      }
      if (status !== 'resolved' && status !== 'archived') {
        md.appendMarkdown(`\n[Resolve](command:markdownComments.resolveComment?${encodeURIComponent(JSON.stringify(data.id))}) · [Delete](command:markdownComments.deleteComment?${encodeURIComponent(JSON.stringify(data.id))}) · [Open in Panel](command:markdownComments.focusComment?${encodeURIComponent(JSON.stringify(data.id))})\n`)
      } else if (status === 'resolved') {
        md.appendMarkdown(`\n[Unresolve](command:markdownComments.unresolveComment?${encodeURIComponent(JSON.stringify(data.id))}) · [Delete](command:markdownComments.deleteComment?${encodeURIComponent(JSON.stringify(data.id))}) · [Open in Panel](command:markdownComments.focusComment?${encodeURIComponent(JSON.stringify(data.id))})\n`)
      } else {
        md.appendMarkdown(`\n[Delete](command:markdownComments.deleteComment?${encodeURIComponent(JSON.stringify(data.id))}) · [Open in Panel](command:markdownComments.focusComment?${encodeURIComponent(JSON.stringify(data.id))})\n`)
      }
      if (hits.length > 1 && comment !== hits[hits.length - 1]) md.appendMarkdown('\n---\n')
    }

    const firstTarget = this.resolved.get(hits[0].data.id)
    if (!firstTarget) return undefined
    const range = new vscode.Range(
      document.positionAt(firstTarget.sourceOffset),
      document.positionAt(firstTarget.sourceOffset + firstTarget.sourceLength),
    )
    return new vscode.Hover(md, range)
  }
}
