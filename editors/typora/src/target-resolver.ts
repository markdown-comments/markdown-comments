// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import type { ParsedComment, ResolvedTarget } from './types'
import type { BlockRange, DOMResolvedTarget } from './types'
import { resolveTargets } from '@markdown-comments/core'
import {
  buildReverseOffsetMap,
  findTopLevelBlockPositions,
  getBlockText,
  mdOffsetToDOMOffset,
  type BlockPos,
} from './source-mapper'

/**
 * Resolve all parsed comments to DOM-level ranges, supporting cross-block
 * targets. Each `DOMResolvedTarget` carries a `blocks: BlockRange[]` array in
 * document order — single-block comments produce `[oneRange]`, cross-block
 * comments produce one entry per top-level `[mdtype][cid]` block they cover.
 *
 * DOM mutation safety: callers (e.g. `CommentPostProcessor.process()`) must
 * use the returned `blockEl` references synchronously. Typora does not mutate
 * the writing area DOM during synchronous JS execution, so references remain
 * valid for the duration of `process()`.
 */
export function resolveTargetsToDOM(
  comments: ParsedComment[],
  markdown: string,
  writingArea: HTMLElement
): Map<string, DOMResolvedTarget> {
  const sourceTargets = resolveTargets(comments, markdown)
  const result = new Map<string, DOMResolvedTarget>()

  let nodeMap: Map<string, any>
  try {
    nodeMap = (window as any).File.editor.nodeMap.allNodes
  } catch {
    return result
  }

  // Shared with capture (see source-mapper.findTopLevelBlockPositions): only
  // top-level blocks are tracked; sub-blocks (table cells, list items,
  // blockquote children) return short/ambiguous toMark() values that match
  // at wrong positions and corrupt sequential position tracking.
  const blockPositions = findTopLevelBlockPositions(writingArea, markdown)

  // Pre-compute the document-order list of covered blocks for the loop below.
  // Iterating Map.keys() preserves insertion order (document order, set by
  // findTopLevelBlockPositions).
  const orderedBlocks = Array.from(blockPositions.keys())

  // Cache reverse offset maps per block to avoid rebuilding per comment when
  // a single block is covered by multiple comments or the same comment via
  // different code paths.
  const reverseMapCache = new Map<HTMLElement, Map<number, number>>()

  for (const [commentId, sourceTarget] of sourceTargets) {
    const comment = comments.find(c => c.data.id === commentId)
    if (!comment) continue

    const blocks = computeCoveringBlockRanges(
      sourceTarget,
      orderedBlocks,
      blockPositions,
      nodeMap,
      reverseMapCache
    )

    if (blocks.length > 0) {
      result.set(commentId, { commentId, blocks, confidence: sourceTarget.confidence })
      continue
    }

    // Backward-compat fallback: when no block in `blockPositions` covers the
    // resolved source range (e.g. exact text isn't present at the expected
    // offset, or the comment was authored against an older block layout),
    // fall back to per-block `indexOf(exact)` and pick the block closest to
    // the resolved source offset. Always produces a single BlockRange.
    const fallback = findBlockByExact(
      comment.data.target.exact,
      sourceTarget,
      orderedBlocks,
      blockPositions,
      nodeMap,
      reverseMapCache
    )
    if (fallback) {
      result.set(commentId, { commentId, blocks: [fallback], confidence: sourceTarget.confidence })
    }
  }

  return result
}

/**
 * For each top-level block whose source range intersects the comment's
 * source range, compute the block's `BlockRange` and accumulate in document
 * order. Uses **half-open** intervals — a comment ending exactly at a block
 * boundary does NOT include that block.
 */
function computeCoveringBlockRanges(
  sourceTarget: ResolvedTarget,
  orderedBlocks: HTMLElement[],
  blockPositions: Map<HTMLElement, BlockPos>,
  nodeMap: Map<string, any>,
  reverseMapCache: Map<HTMLElement, Map<number, number>>
): BlockRange[] {
  const sourceStart = sourceTarget.sourceOffset
  const sourceEnd = sourceStart + sourceTarget.sourceLength
  const blocks: BlockRange[] = []

  for (const blockEl of orderedBlocks) {
    const blockPos = blockPositions.get(blockEl)
    if (!blockPos) continue
    const blockStart = blockPos.start
    const blockEnd = blockStart + blockPos.length

    // Half-open intersection: strict `<` on both ends.
    if (!(sourceStart < blockEnd && sourceEnd > blockStart)) continue

    const range = computeBlockRange(
      blockEl,
      blockPos,
      sourceStart,
      sourceEnd,
      nodeMap,
      reverseMapCache
    )
    if (range) blocks.push(range)
  }

  return blocks
}

/**
 * Compute a single block's contribution to a comment's highlight range.
 *
 * Inputs:
 * - `blockPos`: where this block lives in the Markdown source
 * - `sourceStart`/`sourceEnd`: half-open source range of the comment
 *
 * Returns `null` if the DOM offset translation fails or produces an empty
 * range. For rendered blocks (mermaid/math/fences), returns a `BlockRange`
 * with `isRendered: true` and `startOffset === endOffset === 0`.
 *
 * Exported for unit testing — callers should normally go through
 * `resolveTargetsToDOM`.
 */
export function computeBlockRange(
  blockEl: HTMLElement,
  blockPos: BlockPos,
  sourceStart: number,
  sourceEnd: number,
  nodeMap: Map<string, any>,
  reverseMapCache: Map<HTMLElement, Map<number, number>>
): BlockRange | null {
  const blockStart = blockPos.start
  const blockEndExclusive = blockStart + blockPos.length

  // Clamp the comment's range to the block's range, then translate to
  // block-relative offsets in the block's `toMark()` source.
  const blockSourceStart = Math.max(sourceStart, blockStart)
  const blockSourceEnd = Math.min(sourceEnd, blockEndExclusive)
  const relativeStart = blockSourceStart - blockStart
  const relativeEnd = blockSourceEnd - blockStart

  if (relativeEnd <= relativeStart) return null

  const mdtype = blockEl.getAttribute('mdtype')
  const isRendered = mdtype === 'mermaid' || mdtype === 'math_block' || mdtype === 'fences'

  if (isRendered) {
    return { blockEl, startOffset: 0, endOffset: 0, isRendered: true }
  }

  const cid = blockEl.getAttribute('cid')
  if (!cid) return null
  const node = nodeMap.get(cid)
  if (!node?.toMark) return null
  const blockMd: string = node.toMark()
  const renderedText = getBlockText(blockEl)

  let domStart: number | null
  let domEnd: number | null

  if (!reverseMapCache.has(blockEl)) {
    reverseMapCache.set(blockEl, buildReverseOffsetMap(renderedText, blockMd))
  }
  const reverseMap = reverseMapCache.get(blockEl)!
  domStart = mdOffsetToDOMOffset(reverseMap, relativeStart)
  domEnd = mdOffsetToDOMOffset(reverseMap, relativeEnd)

  if (domStart === null || domEnd === null || domStart >= domEnd) return null

  return {
    blockEl,
    startOffset: domStart,
    endOffset: Math.min(domEnd, renderedText.length),
    isRendered: false,
  }
}

/**
 * Backward-compat single-block fallback. Scans every top-level block's
 * `toMark()` for the comment's exact text — including ALL occurrences
 * within each block, not just the first — and picks the occurrence closest
 * (by absolute source-offset distance) to the resolved source offset.
 * Produces a single `BlockRange`. Used only when
 * `computeCoveringBlockRanges` returns nothing — typically because the
 * exact text isn't present at the expected relative offset within the
 * covering block (older comments, edited Markdown, sub-block content).
 *
 * Note on scope: this fallback iterates only `orderedBlocks` (top-level)
 * for consistency with the primary path. The previous implementation
 * iterated every `[mdtype][cid]` element including sub-blocks; the new
 * restriction is safe because top-level `toMark()` includes its
 * sub-blocks' content (e.g. `<ul>.toMark()` includes each `<li>`'s text),
 * so any exact stored against a sub-block is still findable on its
 * enclosing top-level block. The all-occurrences scan within each top-
 * level block ensures repeated content (e.g. two list items with the
 * same text) still resolves to the right occurrence via source-offset
 * distance.
 *
 * Exported for unit testing — callers should normally go through
 * `resolveTargetsToDOM`.
 */
export function findBlockByExact(
  exact: string,
  sourceTarget: ResolvedTarget,
  orderedBlocks: HTMLElement[],
  blockPositions: Map<HTMLElement, BlockPos>,
  nodeMap: Map<string, any>,
  reverseMapCache: Map<HTMLElement, Map<number, number>>
): BlockRange | null {
  let best: { range: BlockRange; distance: number } | null = null

  for (const blockEl of orderedBlocks) {
    const cid = blockEl.getAttribute('cid')
    if (!cid) continue
    const node = nodeMap.get(cid)
    if (!node?.toMark) continue
    const blockMd: string = node.toMark()

    const mdtype = blockEl.getAttribute('mdtype')
    const isRendered = mdtype === 'mermaid' || mdtype === 'math_block' || mdtype === 'fences'
    const renderedText = getBlockText(blockEl)
    const blockPos = blockPositions.get(blockEl)

    // Scan all occurrences of `exact` within this block's source so
    // repeated content resolves to the occurrence nearest sourceOffset.
    let exactIdx = blockMd.indexOf(exact)
    while (exactIdx !== -1) {
      let domStart: number | null = 0
      let domEnd: number | null = 0
      if (!isRendered) {
        // Always go through the reverse offset map so different source
        // occurrences map to the corresponding rendered offsets — using
        // `renderedText.indexOf` would always return the first occurrence.
        if (!reverseMapCache.has(blockEl)) {
          reverseMapCache.set(blockEl, buildReverseOffsetMap(renderedText, blockMd))
        }
        const reverseMap = reverseMapCache.get(blockEl)!
        domStart = mdOffsetToDOMOffset(reverseMap, exactIdx)
        domEnd = mdOffsetToDOMOffset(reverseMap, exactIdx + exact.length)
      }

      if (domStart !== null && domEnd !== null && (isRendered || domStart < domEnd)) {
        const distance = blockPos
          ? Math.abs(sourceTarget.sourceOffset - (blockPos.start + exactIdx))
          : Infinity

        if (!best || distance < best.distance) {
          const range: BlockRange = isRendered
            ? { blockEl, startOffset: 0, endOffset: 0, isRendered: true }
            : { blockEl, startOffset: domStart, endOffset: Math.min(domEnd, renderedText.length), isRendered: false }
          best = { range, distance }
        }
      }

      // Advance past this occurrence to find the next one.
      exactIdx = blockMd.indexOf(exact, exactIdx + 1)
    }
  }

  return best?.range ?? null
}
