// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import * as vscode from 'vscode'
import type { ParsedComment, ResolvedTarget } from '@markdown-comments/core'
import { effectiveStatus, effectiveType } from '@markdown-comments/core'
import { TYPE_COLORS } from '../shared/constants'

const TYPE_COLORS_BG: Record<string, string> = {
  comment: 'rgba(66, 165, 245, 0.15)',
  suggestion: 'rgba(102, 187, 106, 0.15)',
  question: 'rgba(255, 183, 77, 0.15)',
  issue: 'rgba(239, 83, 80, 0.15)',
  praise: 'rgba(171, 71, 188, 0.15)',
}

const RESOLVED_OPACITY = '0.06'

export class DecorationManager {
  private decorationTypes = new Map<string, vscode.TextEditorDecorationType>()
  private resolvedTypes = new Map<string, vscode.TextEditorDecorationType>()
  private commentBlockType!: vscode.TextEditorDecorationType
  private lastHash = ''
  private readonly extensionUri: vscode.Uri
  private readonly log?: vscode.OutputChannel

  constructor(extensionUri: vscode.Uri, log?: vscode.OutputChannel, gutterIcons = true) {
    this.extensionUri = extensionUri
    this.log = log
    this.buildDecorationTypes(gutterIcons)
  }

  private buildDecorationTypes(gutterIcons: boolean): void {
    let gutterOpts: { gutterIconPath?: vscode.Uri; gutterIconSize?: string } = {}
    if (gutterIcons) {
      try {
        gutterOpts = {
          gutterIconPath: vscode.Uri.joinPath(this.extensionUri, 'media', 'comment-gutter.svg'),
          gutterIconSize: '80%',
        }
      } catch (e) {
        this.log?.appendLine(`Gutter icon init failed (non-fatal): ${e}`)
      }
    }
    for (const [type, bg] of Object.entries(TYPE_COLORS_BG)) {
      const border = TYPE_COLORS[type]
      this.decorationTypes.set(type, vscode.window.createTextEditorDecorationType({
        backgroundColor: bg,
        borderRadius: '2px',
        border: `0 0 0 2px ${border}`,
        overviewRulerColor: border,
        overviewRulerLane: vscode.OverviewRulerLane.Right,
        ...gutterOpts,
      }))
      this.resolvedTypes.set(type, vscode.window.createTextEditorDecorationType({
        backgroundColor: bg.replace(/[\d.]+\)$/, RESOLVED_OPACITY + ')'),
        borderRadius: '2px',
        border: `0 0 0 2px ${border}44`,
        overviewRulerColor: `${border}44`,
        overviewRulerLane: vscode.OverviewRulerLane.Right,
      }))
    }
    this.commentBlockType = vscode.window.createTextEditorDecorationType({
      opacity: '0.4',
      fontStyle: 'italic',
    })
  }

  rebuild(gutterIcons: boolean): void {
    this.dispose()
    this.buildDecorationTypes(gutterIcons)
    this.lastHash = ''
  }

  update(
    editor: vscode.TextEditor,
    comments: ParsedComment[],
    resolved: Map<string, ResolvedTarget>,
    showResolved: boolean,
  ): void {
    const hash = comments.map(c => c.data.id + effectiveType(c.data) + effectiveStatus(c.data)).join(',')
      + '|' + [...resolved.entries()].map(([k, v]) => `${k}:${v.sourceOffset}:${v.sourceLength}`).join(',')
      + '|' + showResolved
    if (hash === this.lastHash) return
    this.lastHash = hash

    const openRanges = new Map<string, vscode.Range[]>()
    const resolvedRanges = new Map<string, vscode.Range[]>()
    for (const type of Object.keys(TYPE_COLORS_BG)) {
      openRanges.set(type, [])
      resolvedRanges.set(type, [])
    }

    for (const comment of comments) {
      const status = effectiveStatus(comment.data)
      if (status === 'archived') continue
      if (status === 'resolved' && !showResolved) continue

      const target = resolved.get(comment.data.id)
      if (!target) continue

      const type = effectiveType(comment.data)
      const start = editor.document.positionAt(target.sourceOffset)
      const end = editor.document.positionAt(target.sourceOffset + target.sourceLength)
      const range = new vscode.Range(start, end)

      if (status === 'resolved') {
        resolvedRanges.get(type)?.push(range) ?? resolvedRanges.set(type, [range])
      } else {
        openRanges.get(type)?.push(range) ?? openRanges.set(type, [range])
      }
    }

    for (const [type, decType] of this.decorationTypes) {
      editor.setDecorations(decType, openRanges.get(type) || [])
    }
    for (const [type, decType] of this.resolvedTypes) {
      editor.setDecorations(decType, resolvedRanges.get(type) || [])
    }

    // Dim the <!-- comment ... --> blocks in source
    const blockRanges: vscode.Range[] = []
    for (const comment of comments) {
      const start = editor.document.positionAt(comment.sourceOffset)
      const end = editor.document.positionAt(comment.sourceOffset + comment.sourceLength)
      blockRanges.push(new vscode.Range(start, end))
    }
    editor.setDecorations(this.commentBlockType, blockRanges)
  }

  clear(editor: vscode.TextEditor): void {
    for (const decType of this.decorationTypes.values()) {
      editor.setDecorations(decType, [])
    }
    for (const decType of this.resolvedTypes.values()) {
      editor.setDecorations(decType, [])
    }
    editor.setDecorations(this.commentBlockType, [])
    this.lastHash = ''
  }

  dispose(): void {
    for (const decType of this.decorationTypes.values()) decType.dispose()
    for (const decType of this.resolvedTypes.values()) decType.dispose()
    this.commentBlockType.dispose()
  }
}
