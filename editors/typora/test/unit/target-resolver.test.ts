// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest'
import { computeBlockRange, findBlockByExact } from '../../src/target-resolver'

/**
 * Unit tests for `computeBlockRange` — the per-block range computation
 * helper extracted from `resolveTargetsToDOM`. These tests exercise
 * boundary conditions with synthetic inputs to catch off-by-one errors at
 * block boundaries.
 */
describe('computeBlockRange', () => {
  // fixture-exempt (block scope): every test in this describe constructs a
  // synthetic `blockPos = { start: <N>, length: <M> }` to deliberately
  // exercise specific boundary conditions of the half-open intersection
  // arithmetic and the rendered/source reverse-map logic. Real fixture
  // data places blocks at their natural document offsets, which would not
  // hit these boundary cases reliably. The toMark/textContent values are
  // either plain text (where rendered === source — Typora-1.13.5-style) or
  // intentionally divergent (e.g. `**bold**` source vs `bold` rendered) to
  // test the reverse-map's behavior in case a future Typora version reverts
  // to stripping markdown markers from rendered text. Real Typora 1.13.5
  // fixtures keep the markers as text nodes, so they don't exercise the
  // divergent-mapping path — making the synthetic inputs the only way to
  // pin down that contract.
  let blockEl: HTMLElement
  let nodeMap: Map<string, any>
  let reverseMapCache: Map<HTMLElement, Map<number, number>>

  beforeEach(() => {
    blockEl = document.createElement('p')
    blockEl.setAttribute('mdtype', 'paragraph')
    blockEl.setAttribute('cid', 'n1')
    blockEl.textContent = 'Hello world this is a test'
    nodeMap = new Map([['n1', { toMark: () => 'Hello world this is a test' }]])
    reverseMapCache = new Map()
  })

  // comment fully inside block
  it('comment fully inside block: relativeStart > 0, relativeEnd < blockLength', () => {
    // Block at md offset 100, length 26. Comment at md 106-115 → "world thi"
    const blockPos = { start: 100, length: 26 }
    const result = computeBlockRange(blockEl, blockPos, 106, 115, nodeMap, reverseMapCache)
    expect(result).not.toBeNull()
    expect(result!.startOffset).toBe(6)
    expect(result!.endOffset).toBe(15)
    expect(result!.isRendered).toBe(false)
  })

  // comment starts before block, ends inside
  it('comment starts before block, ends inside: relativeStart === 0', () => {
    const blockPos = { start: 100, length: 26 }
    // Comment from md 50 (before block) to 105 (inside)
    const result = computeBlockRange(blockEl, blockPos, 50, 105, nodeMap, reverseMapCache)
    expect(result).not.toBeNull()
    expect(result!.startOffset).toBe(0)
    expect(result!.endOffset).toBe(5)
  })

  // comment starts inside, ends after
  it('comment starts inside block, ends after: relativeEnd === blockLength', () => {
    const blockPos = { start: 100, length: 26 }
    // Comment from md 110 (inside) to 200 (past block)
    const result = computeBlockRange(blockEl, blockPos, 110, 200, nodeMap, reverseMapCache)
    expect(result).not.toBeNull()
    expect(result!.startOffset).toBe(10)
    expect(result!.endOffset).toBe(26)
  })

  // comment fully covers block
  it('comment fully covers block: relativeStart === 0, relativeEnd === blockLength', () => {
    const blockPos = { start: 100, length: 26 }
    const result = computeBlockRange(blockEl, blockPos, 50, 200, nodeMap, reverseMapCache)
    expect(result).not.toBeNull()
    expect(result!.startOffset).toBe(0)
    expect(result!.endOffset).toBe(26)
  })

  // boundary: comment ends exactly at blockStart (touches block from below)
  // The half-open intersection [sourceStart, sourceEnd) ∩ [blockStart, blockEnd)
  // collapses to ∅ when sourceEnd === blockStart, so the block must be excluded.
  // The resolveTargetsToDOM intersection check excludes this case before calling
  // computeBlockRange; here we verify computeBlockRange's own behavior — given
  // zero-width inputs it returns null via the empty-range guard.
  it('boundary: comment ends exactly at blockStart (zero-width intersection)', () => {
    const blockPos = { start: 100, length: 26 }
    // Comment [50,100) does NOT overlap [100, 126). relativeStart=0,
    // relativeEnd=0 → null guard.
    const result = computeBlockRange(blockEl, blockPos, 50, 100, nodeMap, reverseMapCache)
    expect(result).toBeNull()
  })

  // boundary: comment starts exactly at blockEnd (touches block from above)
  // Mirror of the blockStart case above, in the opposite direction:
  // sourceStart === blockEnd means [sourceStart, sourceEnd) ∩ [blockStart,
  // blockEnd) = ∅, so the block must be excluded. Together with the
  // blockStart case, this asserts the half-open contract that prevents
  // adjacent-block bleed at both edges.
  it('boundary: comment starts exactly at blockEnd (zero-width intersection)', () => {
    const blockPos = { start: 100, length: 26 }
    // Comment [126,200) does NOT overlap [100, 126). relativeStart=26,
    // relativeEnd=26 → null guard.
    const result = computeBlockRange(blockEl, blockPos, 126, 200, nodeMap, reverseMapCache)
    expect(result).toBeNull()
  })

  // boundary: comment ends at blockEnd - 1 → block IS included
  // (interior-end case: relativeEnd is one short of blockLength)
  it('boundary: comment ends at blockEnd - 1: block IS included', () => {
    const blockPos = { start: 100, length: 26 }
    // Comment from 100 to 125 → relativeStart=0, relativeEnd=25
    const result = computeBlockRange(blockEl, blockPos, 100, 125, nodeMap, reverseMapCache)
    expect(result).not.toBeNull()
    expect(result!.startOffset).toBe(0)
    expect(result!.endOffset).toBe(25)
  })

  // boundary: comment ends exactly at blockEnd → block IS included
  // (sourceEnd === blockStart + length, i.e. the comment ends on the very last
  //  byte of the block). Mirrors the blockEnd - 1 case in the inclusive
  //  direction and asserts the half-open contract from the other side: the
  //  [a, b) range INCLUDES position b−1, so a comment whose sourceEnd equals
  //  blockEnd must include this block with relativeEnd === blockLength.
  //  Together with the two zero-width cases, this fully pins down the
  //  boundary contract.
  it('boundary: comment ends exactly at blockEnd: block IS included with relativeEnd === blockLength', () => {
    const blockPos = { start: 100, length: 26 }
    // Comment from 100 to 126 → relativeStart=0, relativeEnd=26 (=blockLength)
    const result = computeBlockRange(blockEl, blockPos, 100, 126, nodeMap, reverseMapCache)
    expect(result).not.toBeNull()
    expect(result!.startOffset).toBe(0)
    expect(result!.endOffset).toBe(26)
  })

  // empty range guard
  it('empty range guard: relativeStart === relativeEnd returns null', () => {
    const blockPos = { start: 100, length: 26 }
    const result = computeBlockRange(blockEl, blockPos, 110, 110, nodeMap, reverseMapCache)
    expect(result).toBeNull()
  })

  // mdOffsetToDOMOffset failure
  it('cid missing → returns null', () => {
    blockEl.removeAttribute('cid')
    const blockPos = { start: 100, length: 26 }
    const result = computeBlockRange(blockEl, blockPos, 105, 115, nodeMap, reverseMapCache)
    expect(result).toBeNull()
  })

  it('rendered block (mermaid) → returns BlockRange with isRendered: true', () => {
    const mermaidEl = document.createElement('div')
    mermaidEl.setAttribute('mdtype', 'mermaid')
    mermaidEl.setAttribute('cid', 'm1')
    mermaidEl.textContent = 'graph TD'
    const localNodeMap = new Map([['m1', { toMark: () => 'graph TD' }]])

    const blockPos = { start: 0, length: 8 }
    const result = computeBlockRange(mermaidEl, blockPos, 0, 8, localNodeMap, reverseMapCache)
    expect(result).not.toBeNull()
    expect(result!.isRendered).toBe(true)
    expect(result!.startOffset).toBe(0)
    expect(result!.endOffset).toBe(0)
  })

  it('formatted text block (**bold**) maps relative offsets through reverse map', () => {
    const p = document.createElement('p')
    p.setAttribute('mdtype', 'paragraph')
    p.setAttribute('cid', 'b1')
    p.textContent = 'bold'
    const localNodeMap = new Map([['b1', { toMark: () => '**bold**' }]])

    // Block at md 0, length 8. Select all of "**bold**" → relativeStart=0, relativeEnd=8.
    // Reverse map maps source 0 (no entry) → forward scan to 2 → 0, source 8 → sentinel 4.
    const blockPos = { start: 0, length: 8 }
    const result = computeBlockRange(p, blockPos, 0, 8, localNodeMap, reverseMapCache)
    expect(result).not.toBeNull()
    expect(result!.startOffset).toBe(0)
    expect(result!.endOffset).toBe(4)
    expect(result!.isRendered).toBe(false)
  })
})


describe('findBlockByExact (backward-compat fallback)', () => {
  // fixture-exempt (block scope): the within-block repeated-content
  // scenarios these tests need (e.g. two list items with identical text in
  // a single `<ul>`) are not present in `test/vault/fixture-source.md` —
  // `duplicate-content` provides cross-block repeats (two top-level
  // paragraphs), and `list-with-formatting`/`list-with-sub-blocks` provide
  // distinct list-item content. Without a fixture scenario for the
  // within-block case, these tests must construct synthetic toMark values
  // (`'- Yes\n- Yes'`, `'Hello world'`) to exercise the all-occurrences
  // scan in `findBlockByExact`. The not-found test uses synthetic data for
  // the same reason — the assertion is purely about the function returning
  // null when `exact` doesn't appear in any block.
  let writingArea: HTMLElement
  let nodeMap: Map<string, any>
  let reverseMapCache: Map<HTMLElement, Map<number, number>>

  beforeEach(() => {
    writingArea = document.createElement('div')
    nodeMap = new Map()
    reverseMapCache = new Map()
  })

  // Regression: when `exact` repeats inside a single top-level block
  // (e.g., two list items with the same text), the all-occurrences scan
  // must pick the occurrence closest to sourceTarget.sourceOffset. The
  // previous implementation only considered the first occurrence.
  it('picks the occurrence nearest sourceOffset when exact repeats in a top-level block', () => {
    const ulMd = '- Yes\n- Yes'

    const ul = document.createElement('ul')
    ul.setAttribute('mdtype', 'list')
    ul.setAttribute('cid', 'n1')
    // Plain-text content so getBlockText returns 'YesYes' deterministically
    ul.textContent = 'YesYes'
    writingArea.appendChild(ul)
    nodeMap.set('n1', { toMark: () => ulMd })

    const orderedBlocks = [ul]
    const blockPositions = new Map([[ul, { start: 0, length: ulMd.length }]])

    const secondYesIdx = ulMd.indexOf('Yes', ulMd.indexOf('Yes') + 1)
    const sourceTarget = {
      commentId: 'c1',
      sourceOffset: secondYesIdx,
      sourceLength: 3,
      confidence: 'exact' as const,
    }

    const range = findBlockByExact('Yes', sourceTarget, orderedBlocks, blockPositions, nodeMap, reverseMapCache)
    expect(range).not.toBeNull()
    expect(range!.blockEl).toBe(ul)
    // The picked range must point at the SECOND rendered occurrence
    // (offsets 3..6 in 'YesYes'), not the first (0..3). This asserts the
    // all-occurrences scan correctly maps source offset 8 → rendered 3.
    expect(range!.startOffset).toBe(3)
    expect(range!.endOffset).toBe(6)
  })

  // Sanity: when the comment's sourceOffset matches the FIRST occurrence,
  // findBlockByExact picks the first one.
  it('picks the first occurrence when sourceOffset is closer to it', () => {
    const ulMd = '- Yes\n- Yes'

    const ul = document.createElement('ul')
    ul.setAttribute('mdtype', 'list')
    ul.setAttribute('cid', 'n1')
    ul.textContent = 'YesYes'
    writingArea.appendChild(ul)
    nodeMap.set('n1', { toMark: () => ulMd })

    const orderedBlocks = [ul]
    const blockPositions = new Map([[ul, { start: 0, length: ulMd.length }]])

    const firstYesIdx = ulMd.indexOf('Yes')
    const sourceTarget = {
      commentId: 'c1',
      sourceOffset: firstYesIdx,
      sourceLength: 3,
      confidence: 'exact' as const,
    }

    const range = findBlockByExact('Yes', sourceTarget, orderedBlocks, blockPositions, nodeMap, reverseMapCache)
    expect(range).not.toBeNull()
    expect(range!.startOffset).toBe(0)
    expect(range!.endOffset).toBe(3)
  })

  it('returns null when exact is not found in any block', () => {
    const p = document.createElement('p')
    p.setAttribute('mdtype', 'paragraph')
    p.setAttribute('cid', 'n1')
    p.textContent = 'Hello world'
    writingArea.appendChild(p)
    nodeMap.set('n1', { toMark: () => 'Hello world' })

    const orderedBlocks = [p]
    const blockPositions = new Map([[p, { start: 0, length: 11 }]])

    const range = findBlockByExact('xyz', { commentId: 'c1', sourceOffset: 0, sourceLength: 3, confidence: 'exact' }, orderedBlocks, blockPositions, nodeMap, reverseMapCache)
    expect(range).toBeNull()
  })
})
