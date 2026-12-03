// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import type { ParsedComment, ResolvedTarget } from '@markdown-comments/core'
import { effectiveStatus } from '@markdown-comments/core'
import type { WebviewComment } from './protocol/messages'

interface HasLanguageId {
  document: { languageId: string }
}

export function resolveEditor<T extends HasLanguageId>(
  activeEditor: T | undefined,
  lastMarkdownEditor: T | undefined,
): T | undefined {
  if (activeEditor?.document.languageId === 'markdown') return activeEditor
  if (lastMarkdownEditor?.document.languageId === 'markdown') return lastMarkdownEditor
  return undefined
}

/**
 * Whether two document URIs name the same document. A comment started on a selection holds
 * that selection's offset and text, so it can only be written into the document it came from.
 */
export function isSameDocument(a: { toString(): string }, b: { toString(): string }): boolean {
  return a.toString() === b.toString()
}

export function computeMinimalDiff(
  oldText: string,
  newText: string,
): { start: number; oldEnd: number; newEnd: number } {
  let start = 0
  while (start < oldText.length && start < newText.length && oldText[start] === newText[start]) start++
  let oldEnd = oldText.length
  let newEnd = newText.length
  while (oldEnd > start && newEnd > start && oldText[oldEnd - 1] === newText[newEnd - 1]) { oldEnd--; newEnd-- }
  return { start, oldEnd, newEnd }
}

export function mapCommentsForWebview(
  comments: ParsedComment[],
  resolved: Map<string, ResolvedTarget>,
  pendingTargetExact?: string,
): { comments: WebviewComment[]; pendingTargetText?: string } {
  return {
    comments: comments.map(c => ({
      id: c.data.id,
      type: c.data.type,
      content: c.data.content,
      reasoning: c.data.reasoning,
      status: c.data.status,
      created: c.data.created,
      replies: c.data.replies,
      target: c.data.target,
      anchored: resolved.has(c.data.id),
    })),
    pendingTargetText: pendingTargetExact,
  }
}

/** Open and resolved comment counts for the status bar. */
export function countByStatus(comments: ParsedComment[]): { open: number; resolved: number } {
  let open = 0, resolved = 0
  for (const c of comments) {
    const s = effectiveStatus(c.data)
    if (s === 'open') open++
    else if (s === 'resolved') resolved++
  }
  return { open, resolved }
}

export function commentBlocksOverlapRange(
  comments: { sourceOffset: number; sourceLength: number }[],
  changeStart: number,
  changeEnd: number,
): boolean {
  for (const comment of comments) {
    const blockEnd = comment.sourceOffset + comment.sourceLength
    if (changeStart <= blockEnd + 200 && changeEnd >= comment.sourceOffset - 200) {
      return true
    }
  }
  return false
}
