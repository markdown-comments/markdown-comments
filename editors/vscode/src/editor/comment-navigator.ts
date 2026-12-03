// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import * as vscode from 'vscode'
import type { ResolvedTarget } from '@markdown-comments/core'

export function navigateToComment(
  editor: vscode.TextEditor,
  resolved: Map<string, ResolvedTarget>,
  direction: 'next' | 'previous',
): void {
  const targets = [...resolved.values()].sort((a, b) => a.sourceOffset - b.sourceOffset)
  if (targets.length === 0) return

  const cursorOffset = editor.document.offsetAt(editor.selection.active)

  let target: ResolvedTarget | undefined
  if (direction === 'next') {
    target = targets.find(t => t.sourceOffset > cursorOffset) || targets[0]
  } else {
    target = [...targets].reverse().find(t => t.sourceOffset < cursorOffset) || targets[targets.length - 1]
  }

  if (target) {
    const pos = editor.document.positionAt(target.sourceOffset)
    editor.selection = new vscode.Selection(pos, pos)
    editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter)
  }
}
