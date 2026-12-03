// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { log } from './debug-log'

export interface SourceMapping {
  targetExact: string
  prefix: string
  suffix: string
}

/**
 * Position of a single top-level block within the full Markdown source.
 * Returned by `findTopLevelBlockPositions` and consumed by
 * `mapMultiBlockSelection` and `target-resolver.computeBlockRange`.
 */
export interface BlockPos {
  start: number
  length: number
}

/**
 * Elements whose text is UI rather than document content:
 * - `.typora-comment-indicator`: the gutter SVGs the post-processor injects.
 * - CodeMirror's gutter in a fenced code block. With Typora's "Display line
 *   numbers for code fences" preference on, or a fence that asks for line
 *   numbers in its info string, each line carries a
 *   `.CodeMirror-gutter-wrapper` holding a `.CodeMirror-linenumber` digit.
 *   CodeMirror also measures the gutter width with a
 *   `.CodeMirror-gutter-elt` element in `.CodeMirror-measure`.
 * - CodeMirror's drawn cursor in a fenced code block: a `.CodeMirror-cursor`
 *   inside `.CodeMirror-cursors` holding a non-breaking space that is not in
 *   the block's source.
 */
const NON_CONTENT_SELECTOR = [
  '.typora-comment-indicator',
  '.CodeMirror-gutters',
  '.CodeMirror-gutter-wrapper',
  '.CodeMirror-gutter-elt',
  '.CodeMirror-cursors',
  '.CodeMirror-cursor',
].join(', ')

/**
 * TreeWalker `acceptNode` filter shared by `getBlockText` and
 * `getDOMOffsetInBlock`. Rejects text nodes inside the elements listed in
 * `NON_CONTENT_SELECTOR` so plugin-rendered UI, code-block line numbers and
 * CodeMirror's drawn cursor don't pollute the rendered text used for source
 * mapping. A code block therefore yields its code alone, with line numbers
 * shown or hidden.
 *
 * Exported so `compat-check.ts` can verify this filter stays consistent
 * across `getBlockText`, `getDOMOffsetInBlock`, and `wrapTextRange`
 * (post-processor.ts) — they MUST agree, otherwise highlight offsets
 * will be misaligned between resolution and rendering.
 */
export function getBlockTextFilter(node: Node): number {
  const parent = (node as Text).parentElement
  if (parent && parent.nodeType === 1 && parent.closest(NON_CONTENT_SELECTOR))
    return NodeFilter.FILTER_REJECT
  return NodeFilter.FILTER_ACCEPT
}

export function getBlockText(blockEl: HTMLElement): string {
  const walker = document.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT, {
    acceptNode: getBlockTextFilter,
  })
  let text = ''
  let node: Text | null
  while ((node = walker.nextNode() as Text | null)) text += node.data
  return text
}

export function buildReverseOffsetMap(renderedText: string, markdownSource: string): Map<number, number> {
  const map = new Map<number, number>()
  let rIdx = 0, sIdx = 0
  while (rIdx < renderedText.length && sIdx < markdownSource.length) {
    if (renderedText[rIdx] === markdownSource[sIdx]) {
      map.set(sIdx, rIdx)
      rIdx++
      sIdx++
    } else {
      sIdx++ // skip syntax char in Markdown that has no rendered counterpart
    }
  }
  // End sentinel: maps past-the-end of Markdown to past-the-end of rendered
  map.set(markdownSource.length, renderedText.length)
  return map
}

export function mdOffsetToDOMOffset(reverseMap: Map<number, number>, mdOffset: number): number | null {
  if (reverseMap.has(mdOffset)) return reverseMap.get(mdOffset)!
  // mdOffset lands on a syntax char — scan forward to next mapped position
  // A loop rather than Math.max(...keys), since spreading one key per source
  // character overflows the call stack on large blocks.
  let maxKey = -Infinity
  for (const k of reverseMap.keys()) {
    if (k > maxKey) maxKey = k
  }
  for (let s = mdOffset + 1; s <= maxKey; s++) {
    if (reverseMap.has(s)) return reverseMap.get(s)!
  }
  return null
}

export function mapSelectionToSource(selection: Selection, _writingArea: HTMLElement): SourceMapping | null {
  if (selection.rangeCount === 0) return null

  const range = selection.getRangeAt(0)
  const startSub = findContainingBlock(range.startContainer)
  if (!startSub) return null

  // For sub-block crossings within the same top-level container (e.g. two
  // <li>s in one <ul>), use the top-level block so getDOMOffsetInBlock walks
  // text nodes from BOTH sub-blocks. Without this, end offset accumulates only
  // through the first sub-block and the captured targetExact truncates to it.
  // For example, a selection across two list items used to capture only the first.
  const endSub = findContainingBlock(range.endContainer)
  let blockEl = startSub
  if (endSub && endSub !== startSub) {
    const startTop = topLevelOf(startSub)
    const endTop = topLevelOf(endSub)
    if (startTop === endTop) blockEl = startTop
    // Different top-level: caller would have routed to mapMultiBlockSelection;
    // arriving here means it returned null, fall through with startSub anyway.
  }

  const startOffset = getDOMOffsetInBlock(blockEl, range.startContainer, range.startOffset)
  const endOffset = getDOMOffsetInBlock(blockEl, range.endContainer, range.endOffset)

  return mapDOMOffsetToSource(blockEl, startOffset, endOffset)
}

export function mapDOMOffsetToSource(blockEl: HTMLElement, domStartOffset: number, domEndOffset: number): SourceMapping | null {
  // Single getOffsetMap() call; inline the start/end computation rather
  // than dispatching through the primitives (which would each load the
  // offset map again — three loads per call). The semantics here MUST
  // match `mapDOMStartToSourceOffset` and `mapDOMEndToSourceOffset`
  // exactly; if you change either, update this in lockstep.
  const ctx = getOffsetMap(blockEl)
  if (!ctx) return null

  if (domStartOffset > ctx.rendered.length) return null
  if (domEndOffset < 0 || domEndOffset > ctx.rendered.length) return null

  let sourceStart: number
  if (domStartOffset <= 0) {
    sourceStart = 0
  } else {
    const prev = ctx.offsetMap[domStartOffset - 1]
    if (prev === undefined) return null
    sourceStart = prev + 1
  }

  const sourceEnd = ctx.offsetMap[domEndOffset]
  if (sourceEnd === undefined) return null
  if (sourceStart > sourceEnd) return null

  const targetExact = ctx.source.slice(sourceStart, sourceEnd)
  const prefix = extractContext(ctx.source, 0, sourceStart, 50, 'prefix')
  const suffix = extractContext(ctx.source, sourceEnd, ctx.source.length, 50, 'suffix')

  return { targetExact: targetExact.replace(/\n+$/, ''), prefix, suffix }
}

/**
 * Helper for the offset-map primitives below: loads the block's source via
 * `nodeMap.allNodes.get(cid).toMark()`, builds the rendered/source offset map
 * via `buildOffsetMap`, and returns it. Returns `null` if any step fails (no
 * `cid`, no node, empty source/rendered, incomplete two-pointer alignment).
 */
function getOffsetMap(blockEl: HTMLElement): { offsetMap: number[]; rendered: string; source: string } | null {
  const cid = blockEl.getAttribute('cid')
  if (!cid) return null
  let node: any
  try {
    node = (window as any).File.editor.nodeMap.allNodes.get(cid)
  } catch {
    return null
  }
  if (!node || !node.toMark) return null
  const source: string = node.toMark()
  const rendered: string = getBlockText(blockEl)
  if (!rendered || !source) return null
  const offsetMap = buildOffsetMap(rendered, source)
  if (offsetMap[rendered.length] === undefined) return null
  return { offsetMap, rendered, source }
}

/**
 * Map a DOM text offset (within `blockEl`) to a source offset in the block's
 * `toMark()` output, treating the offset as a **selection start**.
 *
 * Asymmetric semantics matching `mapDOMOffsetToSource`:
 * - `domStart === 0` returns `0` (captures leading syntax of the block).
 * - For interior positions, returns `offsetMap[domStart - 1] + 1` — the
 *   source position immediately after the previous rendered char, which
 *   means leading syntax of the rendered char at `domStart` is NOT captured.
 *
 * Returns `null` if the block has no usable `nodeMap` entry, the offset is
 * out of range, or the two-pointer alignment is incomplete.
 */
export function mapDOMStartToSourceOffset(blockEl: HTMLElement, domStart: number): number | null {
  const ctx = getOffsetMap(blockEl)
  if (!ctx) return null
  if (domStart <= 0) return 0
  if (domStart > ctx.rendered.length) return null
  const prev = ctx.offsetMap[domStart - 1]
  if (prev === undefined) return null
  return prev + 1
}

/**
 * Map a DOM text offset (within `blockEl`) to a source offset in the block's
 * `toMark()` output, treating the offset as a **selection end**.
 *
 * Asymmetric semantics matching `mapDOMOffsetToSource`:
 * - `domEnd === renderedText.length` returns `markdownSource.length` (via the
 *   end sentinel) so trailing syntax of the block is captured.
 * - For interior positions, returns `offsetMap[domEnd]` — the source position
 *   where the rendered char at `domEnd` begins, which means trailing syntax
 *   of the rendered char at `domEnd - 1` is NOT captured.
 *
 * Returns `null` if the block has no usable `nodeMap` entry, the offset is
 * out of range, or the two-pointer alignment is incomplete.
 */
export function mapDOMEndToSourceOffset(blockEl: HTMLElement, domEnd: number): number | null {
  const ctx = getOffsetMap(blockEl)
  if (!ctx) return null
  if (domEnd < 0) return null
  if (domEnd > ctx.rendered.length) return null
  return ctx.offsetMap[domEnd] ?? null
}

/**
 * Walk top-level `[mdtype][cid]` blocks under `writingArea`, locating each
 * block's `toMark()` output in the full Markdown via a monotonic `indexOf`.
 *
 * Sub-blocks (table cells, list items, blockquote children — any element
 * whose parent is also a `[mdtype][cid]` block) are skipped because their
 * short/ambiguous `toMark()` values match at wrong positions.
 *
 * The monotonic walk advances `currentPos` past each match so subsequent
 * blocks with identical `toMark()` content resolve to their actual
 * document-order positions instead of repeatedly matching the first
 * occurrence.
 *
 * Shared between capture (`mapMultiBlockSelection` slices `getMarkdown()`
 * with these positions) and resolution (`resolveTargetsToDOM` checks
 * which blocks cover a comment's source range).
 */
export function findTopLevelBlockPositions(
  writingArea: HTMLElement,
  markdown: string
): Map<HTMLElement, BlockPos> {
  const positions = new Map<HTMLElement, BlockPos>()
  let nodeMap: Map<string, any>
  try {
    nodeMap = (window as any).File.editor.nodeMap.allNodes
  } catch {
    return positions
  }

  const blockElements = Array.from(writingArea.querySelectorAll('[mdtype][cid]')) as HTMLElement[]
  let currentPos = 0

  for (const blockEl of blockElements) {
    if (blockEl.parentElement?.closest('[mdtype][cid]')) continue
    const cid = blockEl.getAttribute('cid')
    if (!cid) continue
    const node = nodeMap.get(cid)
    if (!node || !node.toMark) continue
    const blockMd = node.toMark()
    const blockStart = markdown.indexOf(blockMd, currentPos)
    if (blockStart !== -1) {
      positions.set(blockEl, { start: blockStart, length: blockMd.length })
      currentPos = blockStart + blockMd.length
    }
  }
  return positions
}

/**
 * Walk DOM-only top-level `[mdtype][cid]` blocks in document order from
 * `startBlock` to `endBlock` (inclusive). Filters sub-blocks. Returns `[]`
 * if `nextElementSibling` traversal can't reach `endBlock` (e.g., endpoints
 * in different containers).
 *
 * Used by `mapMultiBlockSelection` as a cheap viability check before the
 * heavier offset-map / position-lookup work.
 */
export function walkTopLevelBlocks(startBlock: HTMLElement, endBlock: HTMLElement): HTMLElement[] {
  const result: HTMLElement[] = []
  let current: Element | null = startBlock
  while (current) {
    if (current instanceof HTMLElement &&
        current.hasAttribute('mdtype') &&
        current.hasAttribute('cid') &&
        !current.parentElement?.closest('[mdtype][cid]')) {
      result.push(current)
    }
    if (current === endBlock) return result
    current = current.nextElementSibling
  }
  return []
}

/**
 * Walk up from `blockEl` through any nested `[mdtype][cid]` ancestors to find
 * the topmost enclosing block. For top-level blocks this returns `blockEl`
 * unchanged. For sub-blocks (e.g., `<li>` inside `<ul>`), returns the
 * top-level container (the `<ul>`). Used to normalize selection endpoints
 * before the multi-block path so sub-block selections within a single
 * top-level container collapse to single-block, and selections spanning a
 * sub-block + a sibling top-level block use the correct top-level
 * containers.
 */
export function topLevelOf(blockEl: HTMLElement): HTMLElement {
  let result: HTMLElement = blockEl
  let parent: HTMLElement | null = blockEl.parentElement
  while (parent) {
    const closer = parent.closest('[mdtype][cid]') as HTMLElement | null
    if (!closer) break
    result = closer
    parent = closer.parentElement
  }
  return result
}

/**
 * Orchestrate cross-block selection capture. Returns a `SourceMapping` with
 * `targetExact` sliced byte-identically from `getMarkdown()` (no `toMark()`
 * concatenation), or `null` if any step fails (caller falls through to the
 * truncating Tier 3).
 *
 * Steps:
 * 1. Resolve start/end blocks via `findContainingBlock` + `topLevelOf`.
 *    Same-block returns `null` (single-block caller path handles it).
 * 2. Cheap viability check via `walkTopLevelBlocks`.
 * 3. Compute relative source offsets per endpoint via the asymmetric
 *    `mapDOMStartToSourceOffset` / `mapDOMEndToSourceOffset` primitives.
 * 4. Locate both endpoint blocks in `getMarkdown()` via
 *    `findTopLevelBlockPositions`.
 * 5. Slice `targetExact = md.slice(absStart, absEnd)`, with trailing `\n`
 *    stripped to match the single-block convention.
 * 6. Build prefix/suffix from surrounding `md`. Prefix is enriched via
 *    `prependHeadingToPrefix` to preserve the existing disambiguation rule.
 */
export function mapMultiBlockSelection(sel: Selection, writingArea: HTMLElement): SourceMapping | null {
  if (sel.rangeCount === 0) return null
  const range = sel.getRangeAt(0)

  const startRaw = findContainingBlock(range.startContainer)
  const endRaw = findContainingBlock(range.endContainer)
  if (!startRaw || !endRaw) return null

  const startBlock = topLevelOf(startRaw)
  const endBlock = topLevelOf(endRaw)
  if (startBlock === endBlock) return null

  const blocks = walkTopLevelBlocks(startBlock, endBlock)
  if (blocks.length === 0) return null

  const startDom = getDOMOffsetInBlock(startBlock, range.startContainer, range.startOffset)
  const endDom = getDOMOffsetInBlock(endBlock, range.endContainer, range.endOffset)

  const relStart = mapDOMStartToSourceOffset(startBlock, startDom)
  const relEnd = mapDOMEndToSourceOffset(endBlock, endDom)
  if (relStart === null || relEnd === null) return null

  let md: string
  try {
    md = (window as any).File.editor.getMarkdown()
  } catch {
    return null
  }
  if (!md) return null

  const blockPositions = findTopLevelBlockPositions(writingArea, md)
  const startPos = blockPositions.get(startBlock)
  const endPos = blockPositions.get(endBlock)
  if (!startPos || !endPos) return null

  const absStart = startPos.start + relStart
  const absEnd = endPos.start + relEnd
  if (absEnd <= absStart) return null

  const targetExact = md.slice(absStart, absEnd).replace(/\n+$/, '')
  if (!targetExact) return null

  // Cross-block prefix/suffix use raw `md.slice(...)` rather than
  // `extractContext`'s word-boundary trim. Rationale: a multi-block
  // `targetExact` already contains internal `\n\n` separators that uniquely
  // identify the block sequence — surrounding context is supplementary, not
  // primary disambiguation. Word-boundary trimming on raw slices through
  // block boundaries can produce confusing results (e.g. a prefix that ends
  // mid-block-separator). Keeping the raw 50-char window is consistent with
  // the spec's invariant that targetExact is byte-identical to a substring
  // of getMarkdown().
  const prefixBase = md.slice(Math.max(0, absStart - 50), absStart)
  const prefix = prependHeadingToPrefix(prefixBase, startBlock)
  const suffix = md.slice(absEnd, Math.min(md.length, absEnd + 50))

  return { targetExact, prefix, suffix }
}

function findContainingBlock(node: Node): HTMLElement | null {
  // Use parentNode — Typora's parentElement can return wrong node types inside formatting spans
  let current: Node | null = node
  while (current && current.nodeType !== 9) {
    if (current.nodeType === 1) {
      const el = current as HTMLElement
      if (el.hasAttribute('mdtype') && el.hasAttribute('cid')) return el
    }
    current = current.parentNode
  }
  return null
}

/**
 * Walks visible text nodes within `blockEl` (skipping comment indicators —
 * same filter as `getBlockText`/`wrapTextRange`) and returns the cumulative
 * text-node offset of `targetOffset` within `targetNode`.
 *
 * Exported because `mapMultiBlockSelection` needs to compute DOM offsets
 * within the start/end blocks separately when endpoints fall in different
 * blocks.
 */
export function getDOMOffsetInBlock(blockEl: HTMLElement, targetNode: Node, targetOffset: number): number {
  const walker = document.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT, {
    acceptNode: getBlockTextFilter,
  })
  let offset = 0
  let node: Node | null
  while ((node = walker.nextNode())) {
    if (node === targetNode) return offset + targetOffset
    offset += node.textContent?.length || 0
  }
  return offset
}

export function buildOffsetMap(renderedText: string, markdownSource: string): number[] {
  const map: number[] = []
  let rIdx = 0
  let sIdx = 0

  while (rIdx < renderedText.length && sIdx < markdownSource.length) {
    if (renderedText[rIdx] === markdownSource[sIdx]) {
      map[rIdx] = sIdx
      rIdx++
      sIdx++
    } else {
      sIdx++
    }
  }

  // End sentinel: maps end-of-rendered to end-of-source
  // Only set if all rendered chars were matched
  if (rIdx === renderedText.length) {
    map[renderedText.length] = markdownSource.length
  }

  return map
}

function extractContext(source: string, from: number, to: number, maxLen: number, direction: 'prefix' | 'suffix'): string {
  if (from >= to) return ''

  let text: string
  if (direction === 'prefix') {
    const start = Math.max(from, to - maxLen)
    text = source.slice(start, to)
    if (start > from) {
      const spaceIdx = text.indexOf(' ')
      if (spaceIdx !== -1) text = text.slice(spaceIdx + 1)
    }
  } else {
    const end = Math.min(to, from + maxLen)
    text = source.slice(from, end)
    if (end < to) {
      const spaceIdx = text.lastIndexOf(' ')
      if (spaceIdx !== -1) text = text.slice(0, spaceIdx)
    }
  }

  return text
}

/**
 * Prepend the preceding heading's `toMark()` to a short prefix to enrich
 * disambiguation context. Mirrors the in-place helper inside `computeMapping`
 * so `mapMultiBlockSelection` can apply the same rule.
 */
function prependHeadingToPrefix(prefix: string, startBlock: HTMLElement | null): string {
  if (prefix.length >= 50) return prefix
  if (!startBlock) return prefix
  let prev: Element | null = startBlock.previousElementSibling
  while (prev && !/^h[1-6]$/i.test(prev.tagName)) prev = prev.previousElementSibling
  if (prev?.hasAttribute('cid')) {
    let hNode: any
    try {
      hNode = (window as any).File.editor.nodeMap.allNodes.get(prev.getAttribute('cid'))
    } catch {
      return prefix
    }
    if (hNode?.toMark) {
      const heading = hNode.toMark().replace(/\n+$/, '')
      return (heading + '\n\n' + prefix).slice(-50)
    }
  }
  return prefix
}

export function computeMapping(sel: Selection, text: string, writingArea: HTMLElement): SourceMapping {
  // Multi-block aware capture: try the cross-boundary path first when the
  // selection text contains a paragraph break. Falls through silently to the
  // existing tiers if any step fails. Single-block selections (no `\n\n` in
  // the rendered text) skip this and use the existing tier 1→2→3 logic.
  if (text.includes('\n\n')) {
    try {
      const m = mapMultiBlockSelection(sel, writingArea)
      if (m) return m
    } catch { /* fall through */ }
    // Reached here means the cross-block path returned null or threw despite
    // the rendered text containing a paragraph break — Tier 3 below will
    // truncate the capture to the first block. Leave a trace in the in-memory
    // debug log so future investigations can spot truncation events without
    // surfacing UI noise. Logged at most once per capture; the bounded log
    // (50 entries) self-trims.
    log('cross-block selection fell through to Tier 3 — capture truncated to first block')
  }

  // Tier 3 truncates cross-block selections to the first paragraph as a
  // last-resort guard when the block-aware paths fail.
  const targetText = text.includes('\n\n') ? text.split('\n\n')[0] : text
  if (!targetText.trim()) return { targetExact: text, prefix: '', suffix: '' }

  // Find the containing [cid] block for heading prepend (used by both tier 1 and 2)
  let blockEl: HTMLElement | null = null
  try {
    let el: Node | null = sel.getRangeAt(0).startContainer
    while (el && el !== writingArea) {
      if (el.nodeType === 1 && (el as HTMLElement).hasAttribute?.('cid')) {
        blockEl = el as HTMLElement
        break
      }
      el = el.parentNode
    }
  } catch { /* no block found */ }

  // Tier 1: precise source mapping via Typora's nodeMap
  try {
    const m = mapSelectionToSource(sel, writingArea)
    if (m) return blockEl ? { ...m, prefix: prependHeadingToPrefix(m.prefix, blockEl) } : m
  } catch { /* use fallback */ }

  // Tier 2: block-level context from containing [cid] element
  if (blockEl) {
    try {
      const node = (window as any).File.editor.nodeMap.allNodes.get(blockEl.getAttribute('cid'))
      if (node?.toMark) {
        const blockMd: string = node.toMark()
        const idx = blockMd.indexOf(targetText)
        if (idx !== -1) {
          const prefix = blockMd.slice(Math.max(0, idx - 50), idx)
          const suffix = blockMd.slice(idx + targetText.length, idx + targetText.length + 50)
          return { targetExact: targetText, prefix: prependHeadingToPrefix(prefix, blockEl), suffix }
        }
      }
    } catch { /* fall through */ }
  }

  // Tier 3: search full Markdown, skipping comment blocks
  try {
    const md = (window as any).File.editor.getMarkdown()
    const commentBlockRe = /<!-- comment\n[\s\S]*?\n-->/g
    const ranges: Array<[number, number]> = []
    let m: RegExpExecArray | null
    while ((m = commentBlockRe.exec(md)) !== null) ranges.push([m.index, m.index + m[0].length])
    let searchFrom = 0
    while ((searchFrom = md.indexOf(targetText, searchFrom)) !== -1) {
      if (!ranges.some(([s, e]) => searchFrom >= s && searchFrom < e)) {
        return { targetExact: targetText, prefix: md.slice(Math.max(0, searchFrom - 50), searchFrom), suffix: md.slice(searchFrom + targetText.length, searchFrom + targetText.length + 50) }
      }
      searchFrom++
    }
  } catch { /* fall through */ }

  return { targetExact: targetText, prefix: '', suffix: '' }
}
