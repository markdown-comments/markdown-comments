// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { PostProcessor } from '@typora-community-plugin/core'
import type { CommentStore } from '@markdown-comments/core'
import type { CommentPopover } from './comment-popover'
import type { ParsedComment } from './types'
import { effectiveStatus, effectiveType, segmentOverlaps } from '@markdown-comments/core'
import { resolveTargetsToDOM } from './target-resolver'
import { getBlockTextFilter } from './source-mapper'

/**
 * Per-block view of a single comment for the overlap-segmentation pass.
 * One DOM-resolved comment with `blocks: BlockRange[]` produces one entry
 * per block — multi-block comments contribute multiple entries (one per
 * covered block) and single-block comments contribute one. The downstream
 * `segmentOverlaps` pass operates per-block, so this flattening is
 * necessary.
 */
interface BlockGroupEntry {
  commentId: string
  blockEl: HTMLElement
  startOffset: number
  endOffset: number
  confidence: 'exact' | 'disambiguated' | 'first-occurrence'
  type: string
}

const INDICATOR_SVGS = {
  comment: '<svg viewBox="0 0 14 14" aria-label="comment"><path d="M2 1h10a1 1 0 011 1v7a1 1 0 01-1 1H5l-3 3V10H2a1 1 0 01-1-1V2a1 1 0 011-1z" fill="currentColor"/></svg>',
}

function unwrapHighlights(container: HTMLElement): void {
  const highlights = container.querySelectorAll('.typora-comment-highlight')
  highlights.forEach(el => {
    const parent = el.parentNode
    if (!parent) return
    while (el.firstChild) parent.insertBefore(el.firstChild, el)
    parent.removeChild(el)
    if (parent instanceof HTMLElement) parent.normalize()
  })
  container.querySelectorAll('.typora-comment-indicator').forEach(el => el.remove())
  container.querySelectorAll('.typora-comment-block-highlight').forEach(el => {
    el.classList.remove(
      'typora-comment-block-highlight',
      'typora-comment-type-comment', 'typora-comment-type-suggestion',
      'typora-comment-type-question', 'typora-comment-type-issue',
      'typora-comment-type-praise'
    )
    el.removeAttribute('data-comment-ids')
  })
}

// Fix: clean up stale block-level click handlers before re-applying
function cleanupBlockListeners(container: HTMLElement, listenerMap: WeakMap<HTMLElement, () => void>): void {
  container.querySelectorAll('[data-comment-ids]').forEach(el => {
    const handler = listenerMap.get(el as HTMLElement)
    if (handler) {
      el.removeEventListener('click', handler)
      listenerMap.delete(el as HTMLElement)
    }
  })
}

/**
 * TreeWalker `acceptNode` filter used by `wrapTextRange`. Rejects text
 * nodes inside `.typora-comment-indicator` elements and CodeMirror's
 * line-number gutter and drawn cursor so the highlight pass doesn't try to
 * wrap plugin-rendered gutter UI or CodeMirror's UI in a code block.
 *
 * Re-export of `source-mapper.getBlockTextFilter` so the two filters
 * cannot drift. The compat-check `walker-filter-consistent` invariant
 * still verifies them at runtime as a defense-in-depth check.
 */
export { getBlockTextFilter as wrapRangeFilter } from './source-mapper'

function wrapTextRange(
  blockEl: HTMLElement,
  startOffset: number,
  endOffset: number,
  commentIds: string[],
  commentType: string
): HTMLElement | null {
  // Safety: unwrapHighlights() clears all .typora-comment-highlight before process() runs
  // Collect all text nodes and their offset ranges BEFORE any DOM mutation.
  // Exclude indicator elements (same filter as getBlockText).
  const walker = document.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT, {
    acceptNode: getBlockTextFilter,
  })

  const segments: Array<{ node: Text; rangeStart: number; rangeEnd: number }> = []
  let currentOffset = 0
  let node: Text | null

  while ((node = walker.nextNode() as Text | null)) {
    const nodeEnd = currentOffset + node.length
    if (nodeEnd > startOffset && currentOffset < endOffset) {
      segments.push({
        node,
        rangeStart: Math.max(0, startOffset - currentOffset),
        rangeEnd: Math.min(node.length, endOffset - currentOffset),
      })
    }
    currentOffset = nodeEnd
    if (currentOffset >= endOffset) break
  }

  if (segments.length === 0) return null

  // Wrap in REVERSE order to preserve earlier nodes' offsets.
  // surroundContents on a single text node never throws.
  for (let i = segments.length - 1; i >= 0; i--) {
    const seg = segments[i]
    const range = document.createRange()
    range.setStart(seg.node, seg.rangeStart)
    range.setEnd(seg.node, seg.rangeEnd)

    const span = document.createElement('span')
    span.className = `typora-comment-highlight typora-comment-type-${commentType}`
    span.setAttribute('data-comment-ids', commentIds.join(','))
    span.setAttribute('contenteditable', 'true')
    range.surroundContents(span)
  }

  // Return the first highlight span for this comment (for indicator anchoring)
  return blockEl.querySelector(
    `.typora-comment-highlight[data-comment-ids="${commentIds.join(',')}"]`
  ) as HTMLElement | null
}

function createIndicator(commentIds: string[]): HTMLElement {
  const indicator = document.createElement('span')
  indicator.className = 'typora-comment-indicator'
  indicator.setAttribute('data-comment-ids', commentIds.join(','))
  indicator.setAttribute('contenteditable', 'false')
  indicator.innerHTML = INDICATOR_SVGS.comment
  return indicator
}

interface SavedCursor {
  blockEl: HTMLElement
  textOffset: number
}

function saveCursor(container: HTMLElement): SavedCursor | null {
  const sel = window.getSelection()
  if (!sel || !sel.isCollapsed || !sel.focusNode) return null
  if (!container.contains(sel.focusNode)) return null

  // Find the containing block element ([mdtype][cid])
  // Use parentNode — Typora's parentElement can return wrong node types inside formatting spans
  let node: Node | null = sel.focusNode
  let blockEl: HTMLElement | null = null
  while (node && node !== container) {
    if (node.nodeType === 1 && (node as HTMLElement).hasAttribute?.('mdtype') && (node as HTMLElement).hasAttribute?.('cid')) {
      blockEl = node as HTMLElement
      break
    }
    node = node.parentNode
  }
  if (!blockEl || blockEl === container) return null

  // Compute text offset within the block using TreeWalker
  const walker = document.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT)
  let textOffset = 0
  let textNode: Text | null
  while ((textNode = walker.nextNode() as Text | null)) {
    if (textNode === sel.focusNode) {
      textOffset += sel.focusOffset
      return { blockEl, textOffset }
    }
    textOffset += textNode.length
  }
  return null
}

function restoreCursor(saved: SavedCursor | null): void {
  if (!saved) return

  const walker = document.createTreeWalker(saved.blockEl, NodeFilter.SHOW_TEXT)
  let remaining = saved.textOffset
  let textNode: Text | null
  while ((textNode = walker.nextNode() as Text | null)) {
    if (remaining <= textNode.length) {
      try {
        const sel = window.getSelection()
        if (sel) sel.collapse(textNode, remaining)
      } catch { /* ignore if restore fails */ }
      return
    }
    remaining -= textNode.length
  }
}

function getOffsetTop(el: HTMLElement, container: HTMLElement): number {
  let top = 0
  let current: HTMLElement | null = el
  while (current && current !== container) {
    top += current.offsetTop
    current = current.offsetParent as HTMLElement | null
  }
  return top
}

export class CommentPostProcessor extends PostProcessor {
  private store: CommentStore
  private popover: CommentPopover | null
  private showResolved = true
  private showArchived = false
  private lastMarkdown = ''
  private blockListeners = new WeakMap<HTMLElement, () => void>()

  constructor(store: CommentStore, popover?: CommentPopover) {
    super()
    this.store = store
    this.popover = popover || null
  }

  setPopover(popover: CommentPopover): void {
    this.popover = popover
  }

  setShowResolved(val: boolean): void { this.showResolved = val }
  setShowArchived(val: boolean): void { this.showArchived = val }

  // Allow external reset so next process() doesn't skip
  resetCache(): void {
    this.lastMarkdown = ''
  }

  // Force re-process: reset cache and directly invoke process on #write
  forceReprocess(): void {
    this.lastMarkdown = ''
    const writeEl = document.getElementById('write')
    if (writeEl) this.process(writeEl)
  }

  process(el: HTMLElement): void {
    // Skip if Markdown hasn't changed — avoids cursor disruption on click/scroll
    const markdown = (window as any).File.editor.getMarkdown()
    if (markdown === this.lastMarkdown) return
    this.lastMarkdown = markdown

    // Save cursor position before DOM manipulation
    const savedCursor = saveCursor(el)

    // Fix: clean up block-level listeners before unwrap
    cleanupBlockListeners(el, this.blockListeners)
    unwrapHighlights(el)

    this.store.refresh(markdown)
    const comments = this.store.getComments()
    const resolved = resolveTargetsToDOM(comments, markdown, el)

    // Group resolved targets by block element for overlap segmentation. A
    // multi-block comment contributes one entry per covered block. The
    // `placedCommentIds` set ensures the gutter indicator is placed exactly
    // once per comment, anchored to the FIRST block in document order
    // (which is the first entry encountered as we iterate target.blocks).
    const blockGroups = new Map<HTMLElement, BlockGroupEntry[]>()
    const placedCommentIds = new Set<string>()
    for (const [commentId, target] of resolved) {
      const comment = comments.find(c => c.data.id === commentId)
      if (!comment) continue

      const status = effectiveStatus(comment.data)
      if (status === 'resolved' && !this.showResolved) continue
      if (status === 'archived' && !this.showArchived) continue

      const type = effectiveType(comment.data)

      // Iterate per-block ranges in document order. Single-block comments
      // have one entry; cross-block comments have one per covered block.
      // Indicator placement is gated on `bi === 0` so the indicator anchors
      // to the FIRST block regardless of its kind: when the first block is
      // rendered, the indicator goes here; when the first block is a text
      // block (with later rendered blocks in the same comment), the
      // rendered branch suppresses placement and the deferred blockGroups
      // loop below places the indicator on the first text block.
      for (let bi = 0; bi < target.blocks.length; bi++) {
        const block = target.blocks[bi]
        if (block.isRendered) {
          // Rendered blocks (mermaid/math/fences) — highlight the container
          block.blockEl.classList.add('typora-comment-block-highlight', `typora-comment-type-${type}`)
          if (status === 'resolved') block.blockEl.classList.add('typora-comment-status-resolved')
          // Set data-comment-ids fresh (not appending to stale value)
          block.blockEl.setAttribute('data-comment-ids', commentId)
          const blockEl = block.blockEl
          const handler = () => this.handleClick(blockEl, [commentId])
          this.blockListeners.set(blockEl, handler)
          blockEl.addEventListener('click', handler)

          // Place gutter indicator only when this rendered block is the
          // FIRST block in target.blocks. Otherwise, leave placement to the
          // blockGroups loop so the indicator anchors to the first (text)
          // block.
          if (bi === 0 && !placedCommentIds.has(commentId)) {
            placedCommentIds.add(commentId)
            const indicator = createIndicator([commentId])
            indicator.style.top = `${getOffsetTop(blockEl, el)}px`
            ;(indicator as any)._highlightSpan = blockEl
            el.appendChild(indicator)
            indicator.addEventListener('click', (e) => {
              e.stopPropagation()
              this.handleClick(blockEl, [commentId])
            })
          }
          continue
        }

        const group = blockGroups.get(block.blockEl) || []
        group.push({
          commentId,
          blockEl: block.blockEl,
          startOffset: block.startOffset,
          endOffset: block.endOffset,
          confidence: target.confidence,
          type,
        })
        blockGroups.set(block.blockEl, group)
      }
    }

    // Process each block's targets with overlap segmentation
    for (const [blockEl, targets] of blockGroups) {
      const ranges = targets.map(t => ({
        start: t.startOffset,
        end: t.endOffset,
        commentId: t.commentId,
        type: t.type,
      }))

      const segments = segmentOverlaps(ranges)

      // Apply segments in reverse order to preserve offsets
      for (let i = segments.length - 1; i >= 0; i--) {
        const seg = segments[i]
        const primaryType = ranges.find(r => r.commentId === seg.commentIds[0])?.type || 'comment'

        const comment = comments.find(c => c.data.id === seg.commentIds[0])
        const status = comment ? effectiveStatus(comment.data) : 'open'

        const span = wrapTextRange(blockEl, seg.start, seg.end, seg.commentIds, primaryType)
        if (span) {
          // Apply resolved status and click handlers to ALL spans for this segment
          const allSpans = blockEl.querySelectorAll(
            `.typora-comment-highlight[data-comment-ids="${seg.commentIds.join(',')}"]`
          )
          if (status === 'resolved') {
            allSpans.forEach(s => s.classList.add('typora-comment-status-resolved'))
          }
          allSpans.forEach(s => s.addEventListener('click', () => this.handleClick(s as HTMLElement, seg.commentIds)))

          // Add gutter indicator for comment IDs appearing for the last time
          const lastIds = seg.commentIds.filter(id => {
            if (placedCommentIds.has(id)) return false
            const appearsLater = i < segments.length - 1 &&
              segments.slice(i + 1).some(s => s.commentIds.includes(id))
            return !appearsLater
          })
          if (lastIds.length > 0) {
            lastIds.forEach(id => placedCommentIds.add(id))
            const indicator = createIndicator(lastIds)
            indicator.style.top = `${getOffsetTop(span, el)}px`
            ;(indicator as any)._highlightSpan = span
            el.appendChild(indicator)
            indicator.addEventListener('click', (e) => {
              e.stopPropagation()
              const anchor = (indicator as any)._highlightSpan as HTMLElement
              const target = anchor?.isConnected ? anchor : indicator
              this.handleClick(target, lastIds)
            })
          }

        }
      }
    }

    // Merge same-line gutter indicators into a single icon
    const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 24
    const indicators = el.querySelectorAll('.typora-comment-indicator') as NodeListOf<HTMLElement>
    const lineGroups = new Map<number, HTMLElement[]>()
    for (const ind of indicators) {
      const key = Math.floor(parseFloat(ind.style.top) / lineHeight)
      const group = lineGroups.get(key) || []
      group.push(ind)
      lineGroups.set(key, group)
    }
    for (const [, group] of lineGroups) {
      if (group.length > 1) {
        // Merge all comment IDs into the first indicator, remove the rest
        const allIds = group.flatMap(g => (g.getAttribute('data-comment-ids') || '').split(','))
        const uniqueIds = [...new Set(allIds)]
        const anchor = (group[0] as any)._highlightSpan as HTMLElement
        // Clone to strip old addEventListener handler, then add merged handler
        const merged = group[0].cloneNode(true) as HTMLElement
        merged.setAttribute('data-comment-ids', uniqueIds.join(','))
        ;(merged as any)._highlightSpan = anchor
        group[0].replaceWith(merged)
        merged.addEventListener('click', (e) => {
          e.stopPropagation()
          const target = anchor?.isConnected ? anchor : merged
          this.handleClick(target, uniqueIds)
        })
        group.slice(1).forEach(ind => ind.remove())
      }
    }

    // Restore cursor position after DOM manipulation
    restoreCursor(savedCursor)
  }

  private handleClick(el: HTMLElement, commentIds: string[]): void {
    if (!this.popover) return
    const rect = el.getBoundingClientRect()
    // Fix: proper type guard instead of filter(Boolean) + c!.data
    const comments = commentIds
      .map(id => this.store.getComments().find(c => c.data.id === id))
      .filter((c): c is ParsedComment => c !== undefined)
      .map(c => c.data)

    if (comments.length === 0) return
    if (comments.length === 1) {
      this.popover.showView(rect, comments[0])
    } else {
      this.popover.showStacked(rect, comments)
    }
  }
}
