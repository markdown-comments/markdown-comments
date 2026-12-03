// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import type { CommentPopover } from './comment-popover'
import type { CommentStore } from '@markdown-comments/core'
import { effectiveStatus } from '@markdown-comments/core'
import type { PluginSettingsLike } from './types'
import { mapSelectionToSource } from './source-mapper'

interface Command {
  id: string
  title: string
  scope: 'global' | 'editor'
  hotkey: string
  callback: () => void
}

export function addCommentCommand(popover: CommentPopover, writingArea: HTMLElement): Command {
  return {
    id: 'add',
    scope: 'editor' as const,
    title: 'Add Comment',
    hotkey: 'Cmd+Shift+C',
    callback() {
      const sel = window.getSelection()
      if (!sel || sel.isCollapsed) return
      const range = sel.getRangeAt(0)
      const rect = range.getBoundingClientRect()
      const mapping = mapSelectionToSource(sel, writingArea)
      if (!mapping) return
      popover.showCreate(rect, sel.toString(), mapping)
    }
  }
}

export function toggleVisibilityCommand(writingArea: HTMLElement): Command {
  return {
    id: 'toggle-visibility',
    scope: 'editor' as const,
    title: 'Toggle Comment Visibility',
    hotkey: '',
    callback() {
      writingArea.classList.toggle('typora-comments-hidden')
    }
  }
}

export function nextCommentCommand(store: CommentStore, popover: CommentPopover, settings: PluginSettingsLike): Command {
  return {
    id: 'next',
    scope: 'editor' as const,
    title: 'Next Comment',
    hotkey: '',
    callback() { navigateComment(store, popover, settings, 1) }
  }
}

export function prevCommentCommand(store: CommentStore, popover: CommentPopover, settings: PluginSettingsLike): Command {
  return {
    id: 'prev',
    scope: 'editor' as const,
    title: 'Previous Comment',
    hotkey: '',
    callback() { navigateComment(store, popover, settings, -1) }
  }
}

export function openSidebarCommand(): Command {
  return {
    id: 'open-sidebar',
    scope: 'editor' as const,
    title: 'Open Comments Sidebar',
    hotkey: '',
    callback() { /* placeholder: the comments sidebar is not implemented yet */ }
  }
}

function navigateComment(store: CommentStore, popover: CommentPopover, settings: PluginSettingsLike, direction: 1 | -1): void {
  const comments = store.getComments()
    .filter(c => {
      const status = effectiveStatus(c.data)
      if (status === 'resolved' && !settings.get('showResolved')) return false
      if (status === 'archived' && !settings.get('showArchived')) return false
      return true
    })
    .sort((a, b) => a.sourceOffset - b.sourceOffset)

  // Find highlight elements, skip unanchored.
  // Cross-block invariant: a multi-block comment renders one or more
  // highlight spans per covered block. The CSS attribute selector
  // `[data-comment-ids*="${id}"]` substring-matches any span whose
  // comma-separated id list contains this comment (also matching
  // overlap-segment spans that join multiple comment IDs). `querySelector`
  // returns the FIRST DOM match in document order — i.e., the earliest
  // span anchored to the start of the comment — so navigation lands at
  // the comment's start. No code change is needed for cross-block.
  //
  // TODO: pre-existing latent bug — `*=` is plain substring matching, so
  // id="1" also matches "10", "12", "21", etc. Sequential integer IDs
  // (see CommentPopover.generateId) make collisions plausible once a
  // document has 10+ comments. Fixing requires either zero-padding IDs
  // or switching to a token-aware match (e.g., wrapping IDs in
  // delimiters).
  const navigable = comments
    .map(c => ({
      comment: c,
      el: document.querySelector(`.typora-comment-highlight[data-comment-ids*="${CSS.escape(c.data.id)}"]`) as HTMLElement | null
    }))
    .filter((entry): entry is { comment: typeof comments[0]; el: HTMLElement } => entry.el !== null)

  if (navigable.length === 0) return

  // Find current: closest to viewport center
  const viewCenter = window.innerHeight / 2
  let currentIdx = 0
  let minDist = Infinity
  for (let i = 0; i < navigable.length; i++) {
    const rect = navigable[i].el.getBoundingClientRect()
    const dist = Math.abs(rect.top + rect.height / 2 - viewCenter)
    if (dist < minDist) { minDist = dist; currentIdx = i }
  }

  // Navigate
  const nextIdx = (currentIdx + direction + navigable.length) % navigable.length
  const target = navigable[nextIdx]
  target.el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  popover.showView(target.el.getBoundingClientRect(), target.comment.data)
}