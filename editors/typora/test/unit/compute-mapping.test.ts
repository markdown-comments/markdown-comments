// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { computeMapping } from '../../src/source-mapper'
import {
  findScenarioBlock,
  findScenarioBlocks,
  loadFixture,
  setupWritingArea,
  type BlockFixture,
} from '../fixture-loader'

/**
 * These tests exercise the computeMapping function extracted from main.ts.
 * They reproduce the exact bugs found via runtime instrumentation:
 *
 * TIER 1 (mapSelectionToSource): throws "hasAttribute is not a function"
 *   because findContainingBlock receives a text node whose parentElement
 *   is null or not an Element.
 *
 * TIER 2 (block walk-up): same hasAttribute crash — parentElement of the
 *   text node is null/undefined in Typora's DOM.
 *
 * TIER 3 (full markdown search): works but always returns the FIRST
 *   occurrence — no disambiguation.
 *
 * The fix must make tier 1 or tier 2 succeed, OR make tier 3 disambiguate.
 *
 * Fixture-driven tests exercising the tier 1/2 happy path use
 * `setupWritingArea` with blocks from the latest Typora fixture so they stay
 * in lockstep with Typora's actual `toMark`/`getBlockText` output. Tests
 * that intentionally exercise tier 3 fallback paths or inject errors
 * (detached text nodes, missing CIDs, comment-block markdown) keep their
 * synthetic constructs and are tagged `// fixture-exempt: <reason>`.
 */

const fixtures = loadFixture()

/**
 * Get a scenario's heading block plus all content blocks following it (in
 * document order, up to the next scenario heading or end of array). Used
 * by tests that exercise the heading-prepend disambiguation logic, since
 * `findScenarioBlocks` excludes the heading itself.
 */
function scenarioWithHeading(scenario: string): BlockFixture[] {
  const headingIdx = fixtures.findIndex(
    b => b.mdtype === 'heading' && b.toMark.startsWith(`## scenario: ${scenario}`)
  )
  if (headingIdx === -1) throw new Error(`Scenario heading not found: ${scenario}`)
  const heading = fixtures[headingIdx]
  return [heading, ...findScenarioBlocks(fixtures, scenario)]
}

/**
 * Place a Selection across the cumulative DOM-text range
 * `[startOffset, endOffset]` within `blockEl`, walking visible text nodes
 * the same way `getBlockText` does. Required for blocks whose `innerHTML`
 * contains nested formatting spans (the Typora 1.13.5 fixture innerHTML
 * wraps inline formatting in `<span>`/`<strong>`/etc.) so the selection
 * lands inside the correct text node rather than the block element.
 */
function selectTextRange(blockEl: HTMLElement, startOffset: number, endOffset: number): Selection {
  const walker = document.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT)
  let cum = 0
  let startNode: Text | null = null
  let startOff = 0
  let endNode: Text | null = null
  let endOff = 0
  let node: Text | null
  while ((node = walker.nextNode() as Text | null)) {
    const len = node.data.length
    if (startNode === null && cum + len >= startOffset) {
      startNode = node
      startOff = startOffset - cum
    }
    if (endNode === null && cum + len >= endOffset) {
      endNode = node
      endOff = endOffset - cum
    }
    if (startNode && endNode) break
    cum += len
  }
  if (!startNode || !endNode) {
    throw new Error(`Could not place selection at [${startOffset}, ${endOffset}] in block`)
  }
  const range = document.createRange()
  range.setStart(startNode, startOff)
  range.setEnd(endNode, endOff)
  const sel = window.getSelection()!
  sel.removeAllRanges()
  sel.addRange(range)
  return sel
}

// fixture-exempt (helper): synthetic alternative used by tests that
// intentionally exercise tier-3 fallback paths or error-injection
// scenarios that real Typora fixtures cannot reproduce (e.g., a block
// without a `cid`, a detached text node with `parentElement = null`, or
// markdown containing a `<!-- comment -->` block). Each call site is
// individually tagged.
function setupNodeMap(entries: Array<{ cid: string; markdown: string }>) {
  const nodeMap = new Map<string, { toMark: () => string }>()
  for (const e of entries) nodeMap.set(e.cid, { toMark: () => e.markdown })
  ;(window as any).File = {
    editor: {
      nodeMap: { allNodes: nodeMap },
      getMarkdown: () => { throw new Error('should not reach tier 3') },
    },
  }
  return nodeMap
}

// fixture-exempt (helper): same rationale as `setupNodeMap` — paired with
// it for synthetic tier-3 / error-injection tests.
function makeWritingArea(blocks: Array<{ tag: string; cid: string; mdtype: string; text: string }>): HTMLElement {
  const wa = document.createElement('div')
  wa.id = 'write'
  for (const b of blocks) {
    const el = document.createElement(b.tag)
    el.setAttribute('cid', b.cid)
    el.setAttribute('mdtype', b.mdtype)
    el.textContent = b.text
    wa.appendChild(el)
  }
  document.body.appendChild(wa)
  return wa
}

function selectText(wa: HTMLElement, cid: string, startOffset: number, endOffset: number): Selection {
  const block = wa.querySelector(`[cid="${cid}"]`)!
  const textNode = block.firstChild!
  const range = document.createRange()
  range.setStart(textNode, startOffset)
  range.setEnd(textNode, endOffset)
  const sel = window.getSelection()!
  sel.removeAllRanges()
  sel.addRange(range)
  return sel
}

beforeEach(() => {
  document.body.innerHTML = ''
  delete (globalThis as Record<string, unknown>).File
})

afterEach(() => {
  document.body.innerHTML = ''
  delete (globalThis as Record<string, unknown>).File
})

describe('computeMapping', () => {
  describe('tier 1 — mapSelectionToSource', () => {
    it('does not crash when startContainer is a text node', () => {
      // Fixture-driven: a real paragraph block with nested formatting spans
      // produces a startContainer that's a text node nested inside
      // `<span>`/`<strong>` wrappers. tier 1 must walk up via parentNode to
      // find the [cid] ancestor. Asserts the call returns a defined mapping
      // without throwing.
      const block = findScenarioBlock(fixtures, 'bold-mid-paragraph')
      const { writingArea, blockEls } = setupWritingArea([block])
      const blockEl = blockEls.get(block.cid)!
      const start = block.getBlockText.indexOf('paragraph')
      const end = start + 'paragraph'.length
      const sel = selectTextRange(blockEl, start, end)

      const result = computeMapping(sel, 'paragraph', writingArea)
      expect(result).toBeDefined()
      expect(result.targetExact).toBe('paragraph')
    })
  })

  describe('tier 2 — block-level fallback', () => {
    it('walks up from text node to find [cid] block and extracts prefix/suffix', () => {
      // Fixture-driven: with a real paragraph block tier 1 succeeds (its
      // toMark is identity-mapped to its rendered text), but the prefix /
      // suffix extraction this test asserts is the same code path tier 2
      // takes when tier 1 fails — both call extractContext on a 50-char
      // window around the target. Asserts that the prefix contains text
      // from before the selection and suffix contains text from after.
      const block = findScenarioBlock(fixtures, 'bold-mid-paragraph')
      const { writingArea, blockEls } = setupWritingArea([block])
      const blockEl = blockEls.get(block.cid)!
      const start = block.getBlockText.indexOf('word')
      const end = start + 'word'.length
      const sel = selectTextRange(blockEl, start, end)

      const result = computeMapping(sel, 'word', writingArea)
      expect(result.targetExact).toBe('word')
      expect(result.prefix).toContain('paragraph has a')
      expect(result.suffix).toContain('in the middle.')
    })

    it('prepends preceding heading when prefix is short', () => {
      // Fixture-driven: select the FULL paragraph in `duplicate-content`
      // (target at offset 0 → empty prefix → triggers heading prepend
      // unconditionally). The resulting prefix must end with the
      // scenario heading toMark + the `\n\n` separator.
      //
      // prependHeadingToPrefix strips trailing newlines from toMark()
      // before appending `\n\n`, so the prefix ends with the heading text
      // + `\n\n` regardless of whether Typora's toMark includes a trailing
      // newline. This matches the actual markdown structure where headings
      // are followed by exactly two newlines before the next block.
      const blocks = scenarioWithHeading('duplicate-content')
      const { writingArea, blockEls } = setupWritingArea(blocks)
      const paragraph = blocks.find(b => b.mdtype === 'paragraph')!
      const blockEl = blockEls.get(paragraph.cid)!
      const fullText = paragraph.getBlockText
      const sel = selectTextRange(blockEl, 0, fullText.length)

      const result = computeMapping(sel, fullText, writingArea)
      expect(result.prefix.endsWith('## scenario: duplicate-content\n\n')).toBe(true)
    })

    it('disambiguates repeated text using preceding heading — selects second paragraph', () => {
      // fixture-exempt: this test asserts the heading-prepend
      // disambiguation logic distinguishes the SECOND paragraph from the
      // FIRST when both contain identical text but live under different
      // headings. No fixture scenario provides same-text-different-headings
      // — `duplicate-content` has identical paragraphs under the SAME
      // heading, so heading prepend would produce identical prefixes for
      // both. Adding a dedicated cross-scenario fixture would require
      // re-extracting against an updated fixture-source.md. Keeping the
      // synthetic Section A/B construction is the only way to pin down
      // this disambiguation contract until a fixture scenario exists.
      const wa = makeWritingArea([
        { tag: 'h2', cid: 'h1', mdtype: 'heading', text: 'Section A' },
        { tag: 'p', cid: 'n1', mdtype: 'paragraph', text: 'Same text.' },
        { tag: 'h2', cid: 'h2', mdtype: 'heading', text: 'Section B' },
        { tag: 'p', cid: 'n2', mdtype: 'paragraph', text: 'Same text.' },
      ])
      setupNodeMap([
        { cid: 'h1', markdown: '## Section A' },
        { cid: 'n1', markdown: 'Same text.' },
        { cid: 'h2', markdown: '## Section B' },
        { cid: 'n2', markdown: 'Same text.' },
      ])
      // Select in SECOND paragraph
      const sel = selectText(wa, 'n2', 0, 10)

      const result = computeMapping(sel, 'Same text.', wa)
      // Must contain Section B, NOT Section A
      // resolveTargets checks endsWith(prefix), so prefix must end with heading+\n\n
      expect(result.prefix.endsWith('## Section B\n\n')).toBe(true)
      expect(result.prefix).not.toContain('## Section A')
    })

    it('skips non-heading siblings when walking backwards for heading', () => {
      // Fixture-driven: cross-block-3-paragraphs gives heading + p1 + p2 + p3.
      // Target the THIRD paragraph; prependHeadingToPrefix must skip p2 and
      // p1 (non-heading siblings) and find the scenario heading. Selecting
      // the full paragraph at offset 0 yields an empty prefix that triggers
      // heading prepend, making the assertion deterministic.
      //
      // prependHeadingToPrefix strips trailing newlines from toMark()
      // before appending `\n\n`, so the prefix ends with heading + `\n\n`.
      const blocks = scenarioWithHeading('cross-block-3-paragraphs')
      const { writingArea, blockEls } = setupWritingArea(blocks)
      const paragraphs = blocks.filter(b => b.mdtype === 'paragraph')
      expect(paragraphs.length).toBe(3) // sanity: scenario fixture shape
      const third = paragraphs[2]
      const blockEl = blockEls.get(third.cid)!
      const fullText = third.getBlockText
      const sel = selectTextRange(blockEl, 0, fullText.length)

      const result = computeMapping(sel, fullText, writingArea)
      expect(result.prefix.endsWith('## scenario: cross-block-3-paragraphs\n\n')).toBe(true)
    })

    it('round-trip: computeMapping prefix works with resolveTargets', () => {
      // fixture-exempt: same rationale as the disambiguation test above —
      // round-trip verification across two paragraphs with identical text
      // under DIFFERENT headings is the entire point of this test, and no
      // fixture scenario provides that shape. Without distinct headings,
      // both paragraphs would produce identical prefixes, defeating the
      // round-trip property. Synthetic Section A/B construction is the
      // only way to assert this contract without a dedicated fixture.
      const md = '## Section A\n\nSame text.\n\n## Section B\n\nSame text.'
      const wa = makeWritingArea([
        { tag: 'h2', cid: 'h1', mdtype: 'heading', text: 'Section A' },
        { tag: 'p', cid: 'n1', mdtype: 'paragraph', text: 'Same text.' },
        { tag: 'h2', cid: 'h2', mdtype: 'heading', text: 'Section B' },
        { tag: 'p', cid: 'n2', mdtype: 'paragraph', text: 'Same text.' },
      ])
      setupNodeMap([
        { cid: 'h1', markdown: '## Section A' },
        { cid: 'n1', markdown: 'Same text.' },
        { cid: 'h2', markdown: '## Section B' },
        { cid: 'n2', markdown: 'Same text.' },
      ])
      // Select in SECOND paragraph
      const sel = selectText(wa, 'n2', 0, 10)
      const mapping = computeMapping(sel, 'Same text.', wa)

      // Now verify resolveTargets can use this mapping to find the SECOND occurrence
      const secondIdx = md.lastIndexOf('Same text.')
      const firstIdx = md.indexOf('Same text.')
      expect(secondIdx).not.toBe(firstIdx) // sanity: two occurrences exist

      // resolveTargets checks: markdown.substring(0, matchIndex).endsWith(prefix)
      const beforeSecond = md.substring(0, secondIdx)
      const beforeFirst = md.substring(0, firstIdx)
      expect(beforeSecond.endsWith(mapping.prefix)).toBe(true)
      expect(beforeFirst.endsWith(mapping.prefix)).toBe(false)
    })
  })

  describe('tier 3 — full markdown fallback', () => {
    it('falls through to tier 3 when block has no cid', () => {
      // fixture-exempt: deliberately constructs a block WITHOUT a `cid`
      // attribute so tier 1 (which dereferences `cid`) and tier 2 (which
      // calls `nodeMap.allNodes.get(cid)`) both fail, forcing the tier 3
      // path. Real Typora always emits `cid` on top-level blocks, so no
      // fixture scenario can reproduce this configuration.
      const wa = document.createElement('div')
      wa.id = 'write'
      const p = document.createElement('p')
      p.textContent = 'Hello world'
      // No cid attribute!
      wa.appendChild(p)
      document.body.appendChild(wa)

      ;(window as any).File = {
        editor: {
          nodeMap: { allNodes: new Map() },
          getMarkdown: () => 'Hello world',
        },
      }

      const textNode = p.firstChild!
      const range = document.createRange()
      range.setStart(textNode, 6)
      range.setEnd(textNode, 11)
      const sel = window.getSelection()!
      sel.removeAllRanges()
      sel.addRange(range)

      const result = computeMapping(sel, 'world', wa)
      expect(result.targetExact).toBe('world')
      expect(result.prefix).toContain('Hello ')
    })

    it('skips occurrences inside comment blocks', () => {
      // fixture-exempt: requires a markdown document that already contains
      // a `<!-- comment {...} -->` block to verify tier 3's comment-skip
      // regex. The fixture-source.md document deliberately contains no
      // comment blocks (per its top-of-file note), so the synthetic
      // markdown literal is the only way to exercise this path.
      const wa = document.createElement('div')
      wa.id = 'write'
      const p = document.createElement('p')
      p.textContent = 'target text'
      wa.appendChild(p)
      document.body.appendChild(wa)

      const md = '<!-- comment\n{"target":{"exact":"target text"}}\n-->\n\ntarget text here'
      ;(window as any).File = {
        editor: {
          nodeMap: { allNodes: new Map() },
          getMarkdown: () => md,
        },
      }

      const textNode = p.firstChild!
      const range = document.createRange()
      range.setStart(textNode, 0)
      range.setEnd(textNode, 11)
      const sel = window.getSelection()!
      sel.removeAllRanges()
      sel.addRange(range)

      const result = computeMapping(sel, 'target text', wa)
      // Should find the occurrence OUTSIDE the comment block
      expect(result.suffix).toContain(' here')
    })
  })

  describe('edge cases', () => {
    it('handles null parentElement (detached text node in Typora)', () => {
      // fixture-exempt: the failure mode this test pins down (Selection
      // whose startContainer is a text node with NULL parentElement) is
      // produced by a Typora bug in the live runtime, not by the fixture
      // extractor. Reproducing it requires a detached text node — `new
      // Text('...')` not appended to any element — which no fixture data
      // can express. The synthetic detached node is the minimal way to
      // exercise tier 1's null-parent guard.
      const wa = document.createElement('div')
      wa.id = 'write'
      document.body.appendChild(wa)

      ;(window as any).File = {
        editor: {
          nodeMap: { allNodes: new Map() },
          getMarkdown: () => 'Hello world',
        },
      }

      // Simulate detached text node with null parentElement
      const textNode = document.createTextNode('Hello world')
      // Don't append to any element — parentElement will be null
      const range = document.createRange()
      range.setStart(textNode, 0)
      range.setEnd(textNode, 5)
      const sel = window.getSelection()!
      sel.removeAllRanges()
      sel.addRange(range)

      // Should not crash — should fall through to tier 3
      const result = computeMapping(sel, 'Hello', wa)
      expect(result.targetExact).toBe('Hello')
      expect(result.prefix).toBeDefined()
    })

    it('prepends heading even when tier 1 succeeds with empty prefix', () => {
      // Fixture-driven: with `duplicate-content`, selecting the full
      // paragraph at offset 0 causes mapDOMOffsetToSource to produce an
      // empty prefix. computeMapping then calls prependHeadingToPrefix to
      // ensure the prefix ends with the preceding heading.
      //
      // prependHeadingToPrefix strips trailing newlines from toMark()
      // before appending `\n\n`, so the prefix ends with heading + `\n\n`.
      const blocks = scenarioWithHeading('duplicate-content')
      const { writingArea, blockEls } = setupWritingArea(blocks)
      const paragraph = blocks.find(b => b.mdtype === 'paragraph')!
      const blockEl = blockEls.get(paragraph.cid)!
      const fullText = paragraph.getBlockText
      const sel = selectTextRange(blockEl, 0, fullText.length)

      const result = computeMapping(sel, fullText, writingArea)
      expect(result.prefix.endsWith('## scenario: duplicate-content\n\n')).toBe(true)
    })

    it('truncates cross-block selection to first block', () => {
      // fixture-exempt: this test passes a synthetic two-block `text`
      // string (`'First block\n\nSecond block'`) to computeMapping while
      // the DOM contains only ONE block. The point is to assert that the
      // tier-3 truncation guard splits on `\n\n` and keeps only the first
      // block. A fixture-driven setup with two real blocks would route
      // through `mapMultiBlockSelection` (tier 1's cross-block path) and
      // produce the full multi-block targetExact rather than truncating.
      // The synthetic single-block + fake `text` is the only way to force
      // the tier-3 truncation path.
      const wa = makeWritingArea([
        { tag: 'p', cid: 'n1', mdtype: 'paragraph', text: 'First block' },
      ])
      setupNodeMap([{ cid: 'n1', markdown: 'First block' }])
      const sel = selectText(wa, 'n1', 0, 11)

      const result = computeMapping(sel, 'First block\n\nSecond block', wa)
      expect(result.targetExact).toBe('First block')
    })

    it('returns empty prefix/suffix when all tiers fail', () => {
      // fixture-exempt: requires every tier (1, 2, 3) to fail
      // simultaneously — a detached text node with null parentElement (so
      // tier 1 and tier 2 cannot find the containing block) AND a markdown
      // that doesn't contain the target text (so tier 3 cannot match).
      // Real Typora fixtures cannot reproduce this multi-failure
      // configuration (every fixture block is reachable via its CID and
      // contained in the captured markdown). The synthetic detached node
      // plus mismatched markdown is the only way to assert the
      // empty-result fallback.
      const wa = document.createElement('div')
      wa.id = 'write'
      document.body.appendChild(wa)

      ;(window as any).File = {
        editor: {
          nodeMap: { allNodes: new Map() },
          getMarkdown: () => 'no match here',
        },
      }

      // Create a detached selection
      const textNode = document.createTextNode('ghost text')
      const range = document.createRange()
      range.setStart(textNode, 0)
      range.setEnd(textNode, 5)
      const sel = window.getSelection()!
      sel.removeAllRanges()
      sel.addRange(range)

      const result = computeMapping(sel, 'ghost', wa)
      expect(result.targetExact).toBe('ghost')
      expect(result.prefix).toBe('')
      expect(result.suffix).toBe('')
    })
  })
})
