// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mapDOMOffsetToSource, mapSelectionToSource, findTopLevelBlockPositions } from '../../src/source-mapper'
import { findScenarioBlock, loadFixture, mockBlockFromFixture } from '../fixture-loader'

// Tests below exercise source-mapping against real Typora fixture data
// extracted from a live Typora session (see test/vault/fixture-source.md).
const fixtures = loadFixture()

describe('source-mapper', () => {
  let mockToMark: ReturnType<typeof vi.fn>
  let blockEl: HTMLElement

  beforeEach(() => {
    mockToMark = vi.fn()

    blockEl = document.createElement('p')
    blockEl.setAttribute('mdtype', 'paragraph')
    blockEl.setAttribute('cid', 'n1')

    ;(globalThis as Record<string, unknown>).File = {
      editor: {
        nodeMap: {
          allNodes: new Map([['n1', { toMark: mockToMark }]])
        }
      }
    }
  })

  it('maps plain text selection', () => {
    mockToMark.mockReturnValue('Hello world')
    blockEl.textContent = 'Hello world'

    const result = mapDOMOffsetToSource(blockEl, 6, 11)

    expect(result).toEqual({ targetExact: 'world', prefix: 'Hello ', suffix: '' })
  })

  it('maps bold text selection (browser word-select)', () => {
    // Real plugin scenario: user double-clicks "bold". Browser word-selection
    // lands inside the "bold" text node (NOT including the surrounding **).
    // The fixture confirms ** are separate text nodes (md-meta spans), so
    // DOM offsets and source offsets are 1:1 — the source-mapper does NOT
    // expand the selection to include syntax markers.
    const block = findScenarioBlock(fixtures, 'bold-mid-paragraph')
    const { blockEl } = mockBlockFromFixture(block)
    const start = block.getBlockText.indexOf('bold')
    const end = start + 'bold'.length

    const result = mapDOMOffsetToSource(blockEl, start, end)

    // Real Typora behavior: what's selected in the DOM is what's stored.
    // The resolver later finds 'bold' via indexOf on the rendered text,
    // disambiguated by prefix/suffix — that's how the plugin works end-to-end.
    expect(result?.targetExact).toBe('bold')
  })

  it('maps italic text selection (browser word-select)', () => {
    const block = findScenarioBlock(fixtures, 'italic-mid-paragraph')
    const { blockEl } = mockBlockFromFixture(block)
    const start = block.getBlockText.indexOf('italic')
    const end = start + 'italic'.length

    const result = mapDOMOffsetToSource(blockEl, start, end)

    expect(result?.targetExact).toBe('italic')
  })

  it('maps code span selection (browser word-select)', () => {
    // Real Typora 1.13.5: backticks are text nodes (md-meta spans), so
    // DOM offsets are 1:1 with source. Selecting 'code' returns just 'code' —
    // the resolver later finds it via indexOf in the rendered text,
    // disambiguated by prefix/suffix.
    const block = findScenarioBlock(fixtures, 'code-span')
    const { blockEl } = mockBlockFromFixture(block)
    const start = block.getBlockText.indexOf('code')
    const end = start + 'code'.length

    const result = mapDOMOffsetToSource(blockEl, start, end)

    expect(result?.targetExact).toBe('code')
  })

  it('maps link text selection (browser word-select)', () => {
    // Real Typora 1.13.5: link syntax (brackets, URL) is rendered as text
    // nodes. Selecting just the label 'here' returns 'here' via identity
    // mapping — not the full '[here](url)' wrapper.
    const block = findScenarioBlock(fixtures, 'link-syntax')
    const { blockEl } = mockBlockFromFixture(block)
    const start = block.getBlockText.indexOf('here')
    const end = start + 'here'.length

    const result = mapDOMOffsetToSource(blockEl, start, end)

    expect(result?.targetExact).toBe('here')
  })

  it('extracts prefix and suffix with word boundary trimming', () => {
    mockToMark.mockReturnValue('The quick brown fox jumps over the lazy dog')
    blockEl.textContent = 'The quick brown fox jumps over the lazy dog'

    const result = mapDOMOffsetToSource(blockEl, 10, 19)

    expect(result?.targetExact).toBe('brown fox')
    expect(result?.prefix).toBe('The quick ')
    expect(result?.suffix).toBe(' jumps over the lazy dog')
  })

  it('handles selection at block start with empty prefix', () => {
    mockToMark.mockReturnValue('Hello world')
    blockEl.textContent = 'Hello world'

    const result = mapDOMOffsetToSource(blockEl, 0, 5)

    expect(result).toEqual({ targetExact: 'Hello', prefix: '', suffix: ' world' })
  })

  it('handles selection at block end with empty suffix', () => {
    mockToMark.mockReturnValue('Hello world')
    blockEl.textContent = 'Hello world'

    const result = mapDOMOffsetToSource(blockEl, 6, 11)

    expect(result).toEqual({ targetExact: 'world', prefix: 'Hello ', suffix: '' })
  })

  it('returns null for element without cid', () => {
    blockEl.removeAttribute('cid')
    expect(mapDOMOffsetToSource(blockEl, 0, 5)).toBeNull()
  })

  it('maps strikethrough selection with syntax', () => {
    const block = findScenarioBlock(fixtures, 'strikethrough')
    const { blockEl } = mockBlockFromFixture(block)
    const start = block.getBlockText.indexOf('strikethrough')
    const end = start + 'strikethrough'.length

    const result = mapDOMOffsetToSource(blockEl, start, end)

    // Real Typora behavior: ~~ markers are separate text nodes; selecting just
    // the word returns just the word.
    expect(result?.targetExact).toBe('strikethrough')
  })

  it('maps bold+italic selection with syntax', () => {
    // fixture-exempt: synthetic ***word*** asymmetric mapping (rendered shorter
    // than source). Real Typora 1.13.5 has identity mapping (markers are text
    // nodes) — see bold-italic-nested fixture for actual serialization.
    // Preserved as a regression check for the offset-map algorithm in case a
    // future Typora hides syntax markers from the DOM.
    mockToMark.mockReturnValue('Hello ***world*** today')
    blockEl.textContent = 'Hello world today'

    const result = mapDOMOffsetToSource(blockEl, 6, 11)

    expect(result).toEqual({ targetExact: '***world***', prefix: 'Hello ', suffix: ' today' })
  })

  it('maps partial bold selection including opening syntax', () => {
    // fixture-exempt: synthetic asymmetric mapping (rendered "Hello bold text
    // end" shorter than source "Hello **bold text** end"). Real Typora 1.13.5
    // has identity mapping (markers are text nodes) — see partial-bold-selection
    // fixture for actual serialization. Preserved as a regression check for the
    // offset-map algorithm's expansion of selections that start mid-syntax.
    mockToMark.mockReturnValue('Hello **bold text** end')
    blockEl.textContent = 'Hello bold text end'

    const result = mapDOMOffsetToSource(blockEl, 6, 10)

    expect(result).toEqual({ targetExact: '**bold', prefix: 'Hello ', suffix: ' text** end' })
  })

  it('trims prefix to 50 chars max at word boundary', () => {
    const longPrefix = 'word1 word2 word3 word4 word5 word6 word7 word8 word9 word10 word11 word12 word13 word14 word15'
    const source = `${longPrefix} selected end`
    mockToMark.mockReturnValue(source)
    blockEl.textContent = source

    const selectStart = longPrefix.length + 1
    const result = mapDOMOffsetToSource(blockEl, selectStart, selectStart + 8)

    expect(result?.targetExact).toBe('selected')
    expect(result?.prefix.length).toBeLessThanOrEqual(50)
    // Prefix should start at a word boundary (first char is start of a word)
    expect(result?.prefix).toMatch(/^[a-z]/)
    expect(result?.prefix).toContain(' ')
  })
})

describe('findContainingBlock via parentNode (Typora parentElement bug)', () => {
  it('finds block when parentElement returns a text node instead of an element', () => {
    // fixture-exempt: this test patches parentElement on a text node (via
    // Object.defineProperty) to reproduce the Typora bug where parentElement
    // returns a text node. mockBlockFromFixture builds a real DOM element
    // without the patched accessor, so the bug condition can't be reproduced.
    // The synthetic 'Hello **world** end' source intentionally encodes an
    // asymmetric rendered/source mapping; real Typora 1.13.5 has identity
    // mapping (markers are text nodes — see bold-mid-paragraph fixture).
    // Typora bug: text nodes inside formatting spans have parentElement
    // returning another text node instead of the actual parent element.
    const blockEl = document.createElement('p')
    blockEl.setAttribute('mdtype', 'paragraph')
    blockEl.setAttribute('cid', 'n1')
    blockEl.innerHTML = 'Hello <strong>world</strong> end'

    const nodeMap = new Map()
    nodeMap.set('n1', { toMark: () => 'Hello **world** end' })
    ;(window as any).File = { editor: { nodeMap: { allNodes: nodeMap } } }

    // Get the text node inside <strong>
    const strongEl = blockEl.querySelector('strong')!
    const textNode = strongEl.firstChild!

    // Simulate Typora bug: parentElement returns a text node (wrong type)
    Object.defineProperty(textNode, 'parentElement', {
      get: () => document.createTextNode('bogus'),
      configurable: true,
    })

    // parentNode still returns the correct <strong> element
    expect(textNode.parentNode).toBe(strongEl)

    // Build a mock selection that starts inside the <strong> text node
    const range = document.createRange()
    range.setStart(textNode, 0)
    range.setEnd(textNode, 5)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)

    // mapSelectionToSource calls findContainingBlock internally.
    // With the old parentElement code this would fail; with parentNode it works.
    const result = mapSelectionToSource(sel, blockEl)

    expect(result).not.toBeNull()
    expect(result!.targetExact).toBe('**world**')
  })
})

describe('source-mapper with indicator elements', () => {
  it('ignores injected indicator spans when computing rendered text', () => {
    const blockEl = document.createElement('p')
    blockEl.setAttribute('mdtype', 'paragraph')
    blockEl.setAttribute('cid', 'n1')
    // Simulate text with an indicator span injected by post-processor
    blockEl.innerHTML = 'The quick <span class="typora-comment-highlight">brown</span><span class="typora-comment-indicator"><svg>icon</svg></span> fox'

    const nodeMap = new Map()
    nodeMap.set('n1', { toMark: () => 'The quick brown fox' })
    ;(window as any).File = { editor: { nodeMap: { allNodes: nodeMap } } }

    // Select "brown" — DOM offset 10-15 in clean text "The quick brown fox"
    const result = mapDOMOffsetToSource(blockEl, 10, 15)
    expect(result).not.toBeNull()
    expect(result!.targetExact).toBe('brown')
    expect(result!.prefix).toBe('The quick ')
    expect(result!.suffix).toBe(' fox')
  })

  it('returns null when indicator text corrupts offset map (before fix)', () => {
    const blockEl = document.createElement('p')
    blockEl.setAttribute('mdtype', 'paragraph')
    blockEl.setAttribute('cid', 'n1')
    // Without the fix, textContent would be "The quick brownicon fox"
    // which can't align with "The quick brown fox"
    blockEl.innerHTML = 'Hello <span class="typora-comment-indicator"><svg>X</svg></span>world'

    const nodeMap = new Map()
    nodeMap.set('n1', { toMark: () => 'Hello world' })
    ;(window as any).File = { editor: { nodeMap: { allNodes: nodeMap } } }

    // With fix: indicators stripped, rendered text = "Hello world", aligns fine
    const result = mapDOMOffsetToSource(blockEl, 6, 11)
    expect(result).not.toBeNull()
    expect(result!.targetExact).toBe('world')
  })
})

describe('source-mapper with realistic DOM', () => {
  it('strips indicator elements from textContent fallback', () => {
    const blockEl = document.createElement('p')
    blockEl.setAttribute('mdtype', 'paragraph')
    blockEl.setAttribute('cid', 'n1')
    blockEl.innerHTML = 'Hello <span class="typora-comment-indicator"><svg>X</svg></span>world'

    ;(window as any).File = {
      editor: {
        nodeMap: {
          allNodes: new Map([['n1', { toMark: () => 'Hello world' }]])
        }
      }
    }

    const result = mapDOMOffsetToSource(blockEl, 6, 11)
    expect(result).toEqual({ targetExact: 'world', prefix: 'Hello ', suffix: '' })
  })

  it('preserves correct offsets with highlight spans', () => {
    const blockEl = document.createElement('p')
    blockEl.setAttribute('mdtype', 'paragraph')
    blockEl.setAttribute('cid', 'n1')
    blockEl.innerHTML = 'Start <span class="typora-comment-highlight" contenteditable="true">middle</span> end'

    ;(window as any).File = {
      editor: {
        nodeMap: {
          allNodes: new Map([['n1', { toMark: () => 'Start middle end' }]])
        }
      }
    }

    const result = mapDOMOffsetToSource(blockEl, 6, 12)
    expect(result?.targetExact).toBe('middle')
  })

  it('uses getBlockText (TreeWalker) ignoring DOM pollution', () => {
    const blockEl = document.createElement('p')
    blockEl.setAttribute('mdtype', 'paragraph')
    blockEl.setAttribute('cid', 'n1')
    blockEl.innerHTML = 'Text <span class="typora-comment-indicator"><svg>!</svg></span>here'

    ;(window as any).File = {
      editor: {
        nodeMap: {
          allNodes: new Map([['n1', { toMark: () => 'Text here' }]])
        }
      }
    }

    const result = mapDOMOffsetToSource(blockEl, 5, 9)
    expect(result?.targetExact).toBe('here')
  })

  it('handles heading where toMark includes ## but DOM does not', () => {
    // fixture-exempt: synthetic asymmetric mapping (rendered "My Heading"
    // shorter than source "## My Heading"). Real Typora 1.13.5 renders the
    // heading prefix via <span class="md-heading-prefix">## </span> so
    // getBlockText INCLUDES "## " (see getBlockText 'includes heading prefix
    // text' test). Preserved as a regression check for the offset-map
    // algorithm in case a future Typora hides the heading prefix.
    const blockEl = document.createElement('h2')
    blockEl.setAttribute('mdtype', 'heading')
    blockEl.setAttribute('cid', 'n1')
    blockEl.innerHTML = 'My Heading'

    ;(window as any).File = {
      editor: {
        nodeMap: {
          allNodes: new Map([['n1', { toMark: () => '## My Heading' }]])
        }
      }
    }

    const result = mapDOMOffsetToSource(blockEl, 3, 10)
    expect(result?.targetExact).toBe('Heading')
  })

  it('handles block with both highlights and indicators', () => {
    // fixture-exempt: synthetic asymmetric mapping (rendered "bold text"
    // shorter than source "**bold** text") combined with synthetic indicator
    // and highlight spans. Real Typora 1.13.5 has identity mapping for bold
    // markers (see bold-mid-paragraph fixture). Preserved as a regression
    // check for the indicator/highlight filter + offset-map interaction.
    const blockEl = document.createElement('p')
    blockEl.setAttribute('mdtype', 'paragraph')
    blockEl.setAttribute('cid', 'n1')
    blockEl.innerHTML = '<span class="typora-comment-highlight">bold</span><span class="typora-comment-indicator"><svg>i</svg></span> text'

    ;(window as any).File = {
      editor: {
        nodeMap: {
          allNodes: new Map([['n1', { toMark: () => '**bold** text' }]])
        }
      }
    }

    const result = mapDOMOffsetToSource(blockEl, 5, 9)
    expect(result?.targetExact).toBe('text')
  })
})

import { getBlockText, buildReverseOffsetMap, mdOffsetToDOMOffset } from '../../src/source-mapper'

describe('getBlockText', () => {
  it('returns plain paragraph text', () => {
    const p = document.createElement('p')
    p.textContent = 'Hello world'
    expect(getBlockText(p)).toBe('Hello world')
  })

  it('returns text across bold formatting', () => {
    const p = document.createElement('p')
    p.innerHTML = 'Hello <strong>bold</strong> end'
    expect(getBlockText(p)).toBe('Hello bold end')
  })

  it('excludes indicator element text', () => {
    const p = document.createElement('p')
    p.innerHTML = 'Text<span class="typora-comment-indicator"><svg>X</svg></span> more'
    expect(getBlockText(p)).toBe('Text more')
  })

  it('includes heading prefix text', () => {
    const h2 = document.createElement('h2')
    h2.innerHTML = '<span class="md-heading-prefix">## </span>Title'
    expect(getBlockText(h2)).toBe('## Title')
  })

  it('returns text across nested formatting', () => {
    const p = document.createElement('p')
    p.innerHTML = '<strong><em>bold italic</em></strong>'
    expect(getBlockText(p)).toBe('bold italic')
  })

  it('returns empty string for empty element', () => {
    const p = document.createElement('p')
    expect(getBlockText(p)).toBe('')
  })
})

describe('buildReverseOffsetMap', () => {
  it('maps plain text as identity', () => {
    const map = buildReverseOffsetMap('hello', 'hello')
    expect(map.get(0)).toBe(0)
    expect(map.get(1)).toBe(1)
    expect(map.get(2)).toBe(2)
    expect(map.get(3)).toBe(3)
    expect(map.get(4)).toBe(4)
    expect(map.get(5)).toBe(5) // end sentinel
  })

  it('maps bold markers as identity when both contain them', () => {
    const map = buildReverseOffsetMap('**bold**', '**bold**')
    for (let i = 0; i <= 8; i++) expect(map.get(i)).toBe(i)
  })

  it('maps heading prefix correctly', () => {
    const map = buildReverseOffsetMap('Title', '## Title')
    expect(map.get(3)).toBe(0)
    expect(map.get(4)).toBe(1)
    expect(map.get(5)).toBe(2)
    expect(map.get(6)).toBe(3)
    expect(map.get(7)).toBe(4)
    expect(map.get(8)).toBe(5) // end sentinel
  })

  it('maps trailing newline with end sentinel', () => {
    const map = buildReverseOffsetMap('text', 'text\n')
    expect(map.get(0)).toBe(0)
    expect(map.get(3)).toBe(3)
    expect(map.get(5)).toBe(4) // end sentinel
  })

  it('maps link syntax skipping brackets and URL', () => {
    const map = buildReverseOffsetMap('click here', '[click here](url)')
    expect(map.get(1)).toBe(0)  // 'c' at md index 1 → rendered index 0
    expect(map.get(10)).toBe(9) // 'e' at md index 10 → rendered index 9
    expect(map.get(17)).toBe(10) // end sentinel
  })

  it('maps all-syntax string with end sentinel only', () => {
    const map = buildReverseOffsetMap('', '****')
    expect(map.get(4)).toBe(0) // end sentinel
  })

  it('maps empty strings', () => {
    const map = buildReverseOffsetMap('', '')
    expect(map.get(0)).toBe(0) // end sentinel
  })
})

describe('mdOffsetToDOMOffset', () => {
  it('returns direct match', () => {
    const map = buildReverseOffsetMap('hello', 'hello')
    expect(mdOffsetToDOMOffset(map, 2)).toBe(2)
  })

  it('maps heading start offset', () => {
    const map = buildReverseOffsetMap('Title', '## Title')
    expect(mdOffsetToDOMOffset(map, 3)).toBe(0)
  })

  it('maps heading end offset', () => {
    const map = buildReverseOffsetMap('Title', '## Title')
    expect(mdOffsetToDOMOffset(map, 8)).toBe(5)
  })

  it('forward-scans from syntax char to next mapped position', () => {
    const map = buildReverseOffsetMap('Title', '## Title')
    // mdOffset 0 is '#', not mapped directly — forward scan finds 3→0
    expect(mdOffsetToDOMOffset(map, 0)).toBe(0)
  })

  it('returns null for offset past all keys', () => {
    const map = buildReverseOffsetMap('text', 'text')
    expect(mdOffsetToDOMOffset(map, 10)).toBeNull()
  })

  it('maps trailing newline end sentinel', () => {
    const map = buildReverseOffsetMap('text', 'text\n')
    expect(mdOffsetToDOMOffset(map, 5)).toBe(4)
  })

  it('detects collapsed range (domStart >= domEnd)', () => {
    // "## T" → rendered "T": md offset 2 → forward scan → 3→0, md offset 3 → 0
    const map = buildReverseOffsetMap('T', '## T')
    const start = mdOffsetToDOMOffset(map, 2)
    const end = mdOffsetToDOMOffset(map, 3)
    // Both map to 0 — caller should skip (domStart >= domEnd)
    expect(start).toBe(0)
    expect(end).toBe(0)
  })

  it('forward-scans in a very large block without exceeding the call stack', () => {
    // A long list or table is a single block, so the map can hold a million keys.
    const text = 'a'.repeat(1e6)
    const map = buildReverseOffsetMap(text, '#' + text)
    expect(mdOffsetToDOMOffset(map, 0)).toBe(0)
  })
})


// ---------------------------------------------------------------------------
// Cross-boundary primitives & helpers
// ---------------------------------------------------------------------------

import {
  mapDOMStartToSourceOffset,
  mapDOMEndToSourceOffset,
  findTopLevelBlockPositions,
  walkTopLevelBlocks,
  mapMultiBlockSelection,
  mapSelectionToSource,
  computeMapping,
} from '../../src/source-mapper'

describe('mapDOMStartToSourceOffset', () => {
  let blockEl: HTMLElement

  beforeEach(() => {
    blockEl = document.createElement('p')
    blockEl.setAttribute('mdtype', 'paragraph')
    blockEl.setAttribute('cid', 'n1')
    document.body.appendChild(blockEl)
  })

  function setupBlock(rendered: string, source: string) {
    blockEl.textContent = rendered
    ;(window as any).File = {
      editor: { nodeMap: { allNodes: new Map([['n1', { toMark: () => source }]]) } }
    }
  }

  it('returns 0 for domStart === 0 (captures leading syntax)', () => {
    // fixture-exempt: synthetic asymmetric mapping ("My Heading" / "## My Heading")
    // tests the algorithm's leading-syntax-capture behavior. Real Typora 1.13.5
    // has identity heading mapping (rendered includes "## " prefix). Preserved
    // as a regression check.
    setupBlock('My Heading', '## My Heading')
    expect(mapDOMStartToSourceOffset(blockEl, 0)).toBe(0)
  })

  it('returns prev + 1 for interior positions (matches mapDOMOffsetToSource)', () => {
    // rendered "Hello world" === source "Hello world" — direct mapping
    setupBlock('Hello world', 'Hello world')
    // domStart === 6: prev (offset 5) maps to 5 → returns 6
    expect(mapDOMStartToSourceOffset(blockEl, 6)).toBe(6)
  })

  it('returns null when cid is missing or nodeMap lookup fails', () => {
    setupBlock('text', 'text')
    blockEl.removeAttribute('cid')
    expect(mapDOMStartToSourceOffset(blockEl, 0)).toBeNull()
  })

  it('returns null when buildOffsetMap is incomplete', () => {
    // rendered chars not all present in source — offsetMap[length] is undefined
    setupBlock('xyz', 'a')
    expect(mapDOMStartToSourceOffset(blockEl, 0)).toBeNull()
  })

  // Formatted text **bold**
  it('formatted bold: domStart === 0 returns 0; interior matches offset map', () => {
    // fixture-exempt: synthetic asymmetric mapping ("bold" / "**bold**") tests
    // the algorithm's syntax-marker handling. Real Typora 1.13.5 has identity
    // mapping for bold (markers are text nodes) — see bold-mid-paragraph
    // fixture. Preserved as a regression check.
    setupBlock('bold', '**bold**')
    expect(mapDOMStartToSourceOffset(blockEl, 0)).toBe(0)  // captures leading **
    // domStart === 4: prev offset 3 → 'd' at source offset 5; returns 6
    expect(mapDOMStartToSourceOffset(blockEl, 4)).toBe(6)
  })

  it('returns null for domStart > rendered length', () => {
    setupBlock('abc', 'abc')
    expect(mapDOMStartToSourceOffset(blockEl, 99)).toBeNull()
  })
})

describe('mapDOMEndToSourceOffset', () => {
  let blockEl: HTMLElement

  beforeEach(() => {
    blockEl = document.createElement('p')
    blockEl.setAttribute('mdtype', 'paragraph')
    blockEl.setAttribute('cid', 'n1')
    document.body.appendChild(blockEl)
  })

  function setupBlock(rendered: string, source: string) {
    blockEl.textContent = rendered
    ;(window as any).File = {
      editor: { nodeMap: { allNodes: new Map([['n1', { toMark: () => source }]]) } }
    }
  }

  it('returns markdownSource.length for domEnd === renderedText.length (end sentinel)', () => {
    // fixture-exempt: synthetic asymmetric mapping ("My Heading" / "## My Heading")
    // tests the end-sentinel behavior. Real Typora 1.13.5 has identity heading
    // mapping. Preserved as a regression check.
    setupBlock('My Heading', '## My Heading')
    expect(mapDOMEndToSourceOffset(blockEl, 'My Heading'.length)).toBe('## My Heading'.length)
  })

  it('returns offsetMap[domEnd] for interior positions', () => {
    setupBlock('Hello world', 'Hello world')
    expect(mapDOMEndToSourceOffset(blockEl, 6)).toBe(6)
  })

  it('returns null when cid is missing', () => {
    setupBlock('abc', 'abc')
    blockEl.removeAttribute('cid')
    expect(mapDOMEndToSourceOffset(blockEl, 1)).toBeNull()
  })

  it('returns null when buildOffsetMap is incomplete', () => {
    setupBlock('xyz', 'a')
    expect(mapDOMEndToSourceOffset(blockEl, 1)).toBeNull()
  })

  // Formatted text **bold**
  it('formatted bold: end at "d" returns position before trailing **; end at length returns full source length', () => {
    // fixture-exempt: synthetic asymmetric mapping ("bold" / "**bold**") tests
    // the algorithm's trailing-syntax handling. Real Typora 1.13.5 has identity
    // mapping for bold (markers are text nodes) — see bold-mid-paragraph
    // fixture. Preserved as a regression check.
    setupBlock('bold', '**bold**')
    // domEnd === 4 (end of "bold"): offsetMap[4] is sentinel → markdownSource.length = 8
    expect(mapDOMEndToSourceOffset(blockEl, 4)).toBe(8)
    // domEnd === 3 (just past "bol"): offsetMap[3] = 5 (where 'd' starts in source)
    expect(mapDOMEndToSourceOffset(blockEl, 3)).toBe(5)
  })

  it('returns null for negative domEnd or beyond rendered length', () => {
    setupBlock('abc', 'abc')
    expect(mapDOMEndToSourceOffset(blockEl, -1)).toBeNull()
    expect(mapDOMEndToSourceOffset(blockEl, 99)).toBeNull()
  })
})

describe('findTopLevelBlockPositions', () => {
  let writingArea: HTMLElement
  let nodeMap: Map<string, any>

  beforeEach(() => {
    writingArea = document.createElement('div')
    nodeMap = new Map()
    ;(window as any).File = { editor: { nodeMap: { allNodes: nodeMap } } }
  })

  function addBlock(cid: string, mdtype: string, tag: string, source: string): HTMLElement {
    const el = document.createElement(tag)
    el.setAttribute('mdtype', mdtype)
    el.setAttribute('cid', cid)
    el.textContent = source
    writingArea.appendChild(el)
    nodeMap.set(cid, { toMark: () => source })
    return el
  }

  it('returns block positions in document order', () => {
    const md = 'first\n\nsecond\n\nthird'
    const b1 = addBlock('n1', 'paragraph', 'p', 'first')
    const b2 = addBlock('n2', 'paragraph', 'p', 'second')
    const b3 = addBlock('n3', 'paragraph', 'p', 'third')

    const positions = findTopLevelBlockPositions(writingArea, md)
    const keys = Array.from(positions.keys())
    expect(keys).toEqual([b1, b2, b3])
    expect(positions.get(b1)).toEqual({ start: 0, length: 5 })
    expect(positions.get(b2)).toEqual({ start: 7, length: 6 })
    expect(positions.get(b3)).toEqual({ start: 15, length: 5 })
  })

  it('skips sub-blocks (li inside ul)', () => {
    // fixture-exempt: synthetic minimal list ("- one\n- two") tests the
    // algorithm's sub-block exclusion in isolation. Real Typora 1.13.5 lists
    // (see list-with-formatting fixture) use "*" markers and have
    // <p>-wrapped <li> children, which would conflate this test with
    // unrelated formatting concerns.
    const md = '- one\n- two'
    const ul = addBlock('n1', 'list', 'ul', '- one\n- two')
    // Add nested li sub-blocks
    for (const [cid, text] of [['n2', 'one'], ['n3', 'two']] as const) {
      const li = document.createElement('li')
      li.setAttribute('mdtype', 'list_item')
      li.setAttribute('cid', cid)
      li.textContent = text
      ul.appendChild(li)
      nodeMap.set(cid, { toMark: () => text })
    }
    const positions = findTopLevelBlockPositions(writingArea, md)
    const keys = Array.from(positions.keys())
    expect(keys).toEqual([ul])  // sub-blocks excluded
  })

  it('returns empty when no [mdtype][cid] blocks', () => {
    const positions = findTopLevelBlockPositions(writingArea, 'no blocks')
    expect(positions.size).toBe(0)
  })

  // duplicate content monotonic walk
  it('handles duplicate toMark() content via monotonic walk', () => {
    const md = 'same\n\nsame\n\nsame'
    const b1 = addBlock('n1', 'paragraph', 'p', 'same')
    const b2 = addBlock('n2', 'paragraph', 'p', 'same')
    const b3 = addBlock('n3', 'paragraph', 'p', 'same')

    const positions = findTopLevelBlockPositions(writingArea, md)
    expect(positions.get(b1)?.start).toBe(0)
    expect(positions.get(b2)?.start).toBe(6)
    expect(positions.get(b3)?.start).toBe(12)
  })
})

describe('walkTopLevelBlocks', () => {
  let writingArea: HTMLElement

  beforeEach(() => {
    writingArea = document.createElement('div')
  })

  function addBlock(cid: string, mdtype = 'paragraph', tag = 'p'): HTMLElement {
    const el = document.createElement(tag)
    el.setAttribute('mdtype', mdtype)
    el.setAttribute('cid', cid)
    writingArea.appendChild(el)
    return el
  }

  it('returns single block when start === end', () => {
    const b = addBlock('n1')
    expect(walkTopLevelBlocks(b, b)).toEqual([b])
  })

  it('returns ordered blocks for adjacent paragraphs', () => {
    const b1 = addBlock('n1')
    const b2 = addBlock('n2')
    const b3 = addBlock('n3')
    expect(walkTopLevelBlocks(b1, b3)).toEqual([b1, b2, b3])
  })

  it('skips sub-blocks during traversal', () => {
    const ul = addBlock('n1', 'list', 'ul')
    const li1 = document.createElement('li')
    li1.setAttribute('mdtype', 'list_item')
    li1.setAttribute('cid', 'n2')
    ul.appendChild(li1)
    const p = addBlock('n3')

    expect(walkTopLevelBlocks(ul, p)).toEqual([ul, p])
  })

  it('returns [] when endpoints are in different containers', () => {
    const containerA = document.createElement('div')
    const containerB = document.createElement('div')
    document.body.appendChild(containerA)
    document.body.appendChild(containerB)

    const a = document.createElement('p')
    a.setAttribute('mdtype', 'paragraph')
    a.setAttribute('cid', 'n1')
    containerA.appendChild(a)

    const b = document.createElement('p')
    b.setAttribute('mdtype', 'paragraph')
    b.setAttribute('cid', 'n2')
    containerB.appendChild(b)

    expect(walkTopLevelBlocks(a, b)).toEqual([])
  })
})

describe('mapMultiBlockSelection', () => {
  let writingArea: HTMLElement
  let nodeMap: Map<string, any>
  let mockGetMarkdown: ReturnType<typeof vi.fn>

  beforeEach(() => {
    writingArea = document.createElement('div')
    document.body.innerHTML = ''
    document.body.appendChild(writingArea)
    nodeMap = new Map()
    mockGetMarkdown = vi.fn()
    ;(window as any).File = {
      editor: {
        nodeMap: { allNodes: nodeMap },
        getMarkdown: mockGetMarkdown,
      }
    }
  })

  function addBlock(cid: string, mdtype: string, tag: string, source: string): HTMLElement {
    const el = document.createElement(tag)
    el.setAttribute('mdtype', mdtype)
    el.setAttribute('cid', cid)
    el.textContent = source.replace(/^#+ /, '').replace(/\n+$/, '')
    writingArea.appendChild(el)
    nodeMap.set(cid, { toMark: () => source })
    return el
  }

  function selectAcross(startBlock: HTMLElement, startOffset: number, endBlock: HTMLElement, endOffset: number): Selection {
    const startText = startBlock.firstChild!
    const endText = endBlock.firstChild!
    const range = document.createRange()
    range.setStart(startText, startOffset)
    range.setEnd(endText, endOffset)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)
    return sel
  }

  // heading + paragraph
  it('cross-block heading + paragraph: targetExact is the slice from getMarkdown()', () => {
    // fixture-exempt: synthetic asymmetric heading mapping (rendered "Heading"
    // / source "## Heading"). The addBlock helper strips the "## " prefix
    // when populating textContent — testing the algorithm's slice-from-source
    // semantics with a heading prefix that the synthetic DOM doesn't expose.
    // Real Typora 1.13.5 has identity heading mapping; preserved as a
    // regression check for the cross-block algorithm with prefix-bearing
    // blocks.
    const md = '## Heading\n\nFollowing paragraph.'
    mockGetMarkdown.mockReturnValue(md)
    const h = addBlock('n1', 'heading', 'h2', '## Heading')
    const p = addBlock('n2', 'paragraph', 'p', 'Following paragraph.')

    // Select from "Heading" through end of "paragraph"
    const sel = selectAcross(h, 0, p, 'Following paragraph.'.length)
    const result = mapMultiBlockSelection(sel, writingArea)

    expect(result).not.toBeNull()
    expect(result!.targetExact).toBe('## Heading\n\nFollowing paragraph.')
  })

  // 3 paragraphs
  it('cross-block 3 paragraphs: targetExact byte-identical to source slice', () => {
    const md = 'one\n\ntwo\n\nthree'
    mockGetMarkdown.mockReturnValue(md)
    const p1 = addBlock('n1', 'paragraph', 'p', 'one')
    addBlock('n2', 'paragraph', 'p', 'two')
    const p3 = addBlock('n3', 'paragraph', 'p', 'three')

    const sel = selectAcross(p1, 0, p3, 'three'.length)
    const result = mapMultiBlockSelection(sel, writingArea)

    expect(result).not.toBeNull()
    expect(result!.targetExact).toBe('one\n\ntwo\n\nthree')
  })

  // viability fail
  it('returns null when walkTopLevelBlocks returns []', () => {
    // endpoints in different containers
    const containerA = document.createElement('div')
    const containerB = document.createElement('div')
    writingArea.appendChild(containerA)
    writingArea.appendChild(containerB)

    const a = document.createElement('p')
    a.setAttribute('mdtype', 'paragraph')
    a.setAttribute('cid', 'n1')
    a.textContent = 'a'
    containerA.appendChild(a)
    nodeMap.set('n1', { toMark: () => 'a' })

    const b = document.createElement('p')
    b.setAttribute('mdtype', 'paragraph')
    b.setAttribute('cid', 'n2')
    b.textContent = 'b'
    containerB.appendChild(b)
    nodeMap.set('n2', { toMark: () => 'b' })

    mockGetMarkdown.mockReturnValue('a\n\nb')

    const sel = selectAcross(a, 0, b, 1)
    expect(mapMultiBlockSelection(sel, writingArea)).toBeNull()
  })

  // findTopLevelBlockPositions lacks endpoint
  it('returns null when getMarkdown does not contain the block source', () => {
    const md = 'completely different content'
    mockGetMarkdown.mockReturnValue(md)
    const p1 = addBlock('n1', 'paragraph', 'p', 'one')
    const p2 = addBlock('n2', 'paragraph', 'p', 'two')

    const sel = selectAcross(p1, 0, p2, 3)
    expect(mapMultiBlockSelection(sel, writingArea)).toBeNull()
  })

  // primitive returns null
  it('returns null when start primitive fails (cid missing)', () => {
    const md = 'one\n\ntwo'
    mockGetMarkdown.mockReturnValue(md)
    const p1 = addBlock('n1', 'paragraph', 'p', 'one')
    const p2 = addBlock('n2', 'paragraph', 'p', 'two')
    p1.removeAttribute('cid')

    const sel = selectAcross(p1, 0, p2, 3)
    expect(mapMultiBlockSelection(sel, writingArea)).toBeNull()
  })

  // trailing \n stripped
  it('strips trailing newline from targetExact', () => {
    const md = 'first\n\nsecond\n'
    mockGetMarkdown.mockReturnValue(md)
    const p1 = addBlock('n1', 'paragraph', 'p', 'first')
    const p2 = addBlock('n2', 'paragraph', 'p', 'second\n')

    // Select end-of-block past the rendered text
    const sel = selectAcross(p1, 0, p2, 'second'.length)
    const result = mapMultiBlockSelection(sel, writingArea)

    expect(result).not.toBeNull()
    expect(result!.targetExact.endsWith('\n')).toBe(false)
  })
})

describe('computeMapping multi-block', () => {
  let writingArea: HTMLElement
  let nodeMap: Map<string, any>
  let mockGetMarkdown: ReturnType<typeof vi.fn>

  beforeEach(() => {
    writingArea = document.createElement('div')
    document.body.innerHTML = ''
    document.body.appendChild(writingArea)
    nodeMap = new Map()
    mockGetMarkdown = vi.fn()
    ;(window as any).File = {
      editor: {
        nodeMap: { allNodes: nodeMap },
        getMarkdown: mockGetMarkdown,
      }
    }
  })

  function addBlock(cid: string, source: string): HTMLElement {
    const el = document.createElement('p')
    el.setAttribute('mdtype', 'paragraph')
    el.setAttribute('cid', cid)
    el.textContent = source
    writingArea.appendChild(el)
    nodeMap.set(cid, { toMark: () => source })
    return el
  }

  // single-block unchanged
  it('single-block: behavior unchanged', () => {
    const md = 'Hello world'
    mockGetMarkdown.mockReturnValue(md)
    const p = addBlock('n1', 'Hello world')

    const range = document.createRange()
    range.setStart(p.firstChild!, 6)
    range.setEnd(p.firstChild!, 11)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)

    const result = computeMapping(sel, sel.toString(), writingArea)
    expect(result.targetExact).toBe('world')
  })

  // cross-block falls through to Tier 3 when multi-block path fails
  it('falls through to Tier 3 when mapMultiBlockSelection returns null', () => {
    // fixture-exempt: this test deliberately constructs mismatched DOM/source
    // pairs (DOM text "aaa"/"bbb", toMark sources "something_else"/"and_again")
    // to force `mapMultiBlockSelection` to fail block lookup so the Tier-3
    // fallback path is exercised. Real Typora fixtures always have matching
    // DOM and source by construction, so they cannot reproduce this failure
    // mode. The string content here is intentionally synthetic and unrelated
    // to any markdown serialization assumption.
    const md = 'aaa\n\nbbb'
    mockGetMarkdown.mockReturnValue(md)
    // Build blocks but with mismatched source (so multi-block path fails to
    // locate them in `md`).
    const p1 = document.createElement('p')
    p1.setAttribute('mdtype', 'paragraph')
    p1.setAttribute('cid', 'n1')
    p1.textContent = 'aaa'
    writingArea.appendChild(p1)
    nodeMap.set('n1', { toMark: () => 'something_else' })

    const p2 = document.createElement('p')
    p2.setAttribute('mdtype', 'paragraph')
    p2.setAttribute('cid', 'n2')
    p2.textContent = 'bbb'
    writingArea.appendChild(p2)
    nodeMap.set('n2', { toMark: () => 'and_again' })

    const range = document.createRange()
    range.setStart(p1.firstChild!, 0)
    range.setEnd(p2.firstChild!, 3)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)

    const result = computeMapping(sel, 'aaa\n\nbbb', writingArea)
    // Tier 3 truncates at \n\n, returning just the first block as fallback
    expect(result.targetExact.includes('\n\n')).toBe(false)
  })

  // selection ending mid-paragraph
  it('cross-block selection ending mid-paragraph: end offset is correct', () => {
    const md = 'first\n\nsecond paragraph'
    mockGetMarkdown.mockReturnValue(md)
    const p1 = addBlock('n1', 'first')
    const p2 = addBlock('n2', 'second paragraph')

    // Select from "first" through "second" (mid-p2)
    const range = document.createRange()
    range.setStart(p1.firstChild!, 0)
    range.setEnd(p2.firstChild!, 'second'.length)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)

    const result = computeMapping(sel, 'first\n\nsecond', writingArea)
    expect(result.targetExact).toBe('first\n\nsecond')
  })
})

describe('findTopLevelBlockPositions perf', () => {
  // Targets the resolver-side hotspot: findTopLevelBlockPositions runs
  // node.toMark() + monotonic indexOf for every top-level [mdtype][cid] block.
  // For a 100-block document with cumulative markdown ≈ a few KB this should
  // complete well under 50ms — anything slower likely means a regression to
  // the O(blocks × md.length) scan or accidental re-entrancy.
  //
  // Complements the render perf regression in post-processor.test.ts (which
  // mocks the resolver and only times the render loop).
  it('100-block doc: completes in <50ms', () => {
    // fixture-exempt: synthetic 100-block doc tests the algorithm's scaling
    // behavior. Real Typora fixtures (currently 18 scenarios / 68 blocks)
    // aren't large enough to exercise the perf regression we care about.
    const writingArea = document.createElement('div')
    const nodeMap = new Map<string, { toMark: () => string }>()
    const parts: string[] = []

    for (let i = 0; i < 100; i++) {
      const cid = `p${i}`
      const md = `Paragraph ${i} content here with some filler words.`
      const el = document.createElement('p')
      el.setAttribute('mdtype', 'paragraph')
      el.setAttribute('cid', cid)
      el.textContent = md
      writingArea.appendChild(el)
      nodeMap.set(cid, { toMark: () => md })
      parts.push(md)
    }
    const markdown = parts.join('\n\n')

    ;(window as any).File = { editor: { nodeMap: { allNodes: nodeMap } } }

    const start = performance.now()
    const positions = findTopLevelBlockPositions(writingArea, markdown)
    const elapsed = performance.now() - start

    // Sanity: every block was located.
    expect(positions.size).toBe(100)
    // Generous bound — happy-dom is slower than real browsers but 50ms is
    // still a comfortable ceiling for a 100-block lookup.
    expect(elapsed).toBeLessThan(50)
  })
})

describe('mapSelectionToSource — sub-block crossings (regression)', () => {
  // fixture-exempt (block scope): every test in this describe constructs a
  // bespoke synthetic DOM (lists, tables, blockquote, nested lists) with
  // matching synthetic toMark sources to exercise topLevelOf + sub-block
  // crossing semantics. Real Typora fixtures (list-with-formatting,
  // list-with-sub-blocks, table-cells, blockquote) have getBlockText that
  // strips list bullets and table separators, which would change the
  // assertions about cumulative offsets. These tests are pure-algorithm
  // regression checks for the sub-block crossing fix.
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('uses top-level block when selection crosses sub-blocks of the same parent', () => {
    // Selecting "dsfs" + "Dfsf" (two <li>s in
    // one <ul>) used to capture only "dsfs" because mapSelectionToSource used
    // the first <li> as blockEl and getDOMOffsetInBlock walked only its text
    // nodes. Fix: detect sub-block crossing within same top-level container
    // and use the <ul> as blockEl so both items' text nodes are walked.
    const writeEl = document.createElement('div')
    writeEl.id = 'write'
    const ul = document.createElement('ul')
    ul.setAttribute('mdtype', 'list')
    ul.setAttribute('cid', 'ul1')
    const li1 = document.createElement('li')
    li1.setAttribute('mdtype', 'list_item')
    li1.setAttribute('cid', 'li1')
    li1.appendChild(document.createTextNode('dsfs'))
    const li2 = document.createElement('li')
    li2.setAttribute('mdtype', 'list_item')
    li2.setAttribute('cid', 'li2')
    li2.appendChild(document.createTextNode('Dfsf'))
    ul.appendChild(li1)
    ul.appendChild(li2)
    writeEl.appendChild(ul)

    ;(globalThis as Record<string, unknown>).File = {
      editor: {
        nodeMap: {
          allNodes: new Map<string, { toMark: () => string }>([
            ['ul1', { toMark: () => '* dsfs\n* Dfsf' }],
            ['li1', { toMark: () => 'dsfs' }],
            ['li2', { toMark: () => 'Dfsf' }],
          ]),
        },
      },
    }

    // Build a selection from start of li1 text to end of li2 text
    const sel = window.getSelection()!
    const range = document.createRange()
    range.setStart(li1.firstChild!, 0)
    range.setEnd(li2.firstChild!, 4)
    sel.removeAllRanges()
    sel.addRange(range)

    const result = mapSelectionToSource(sel, writeEl)
    expect(result).not.toBeNull()
    // Should capture the full list source (or close to it), not just "dsfs"
    expect(result!.targetExact.length).toBeGreaterThan(4)
    expect(result!.targetExact).toContain('dsfs')
    expect(result!.targetExact).toContain('Dfsf')
  })

  it('uses the sub-block when selection is contained within one sub-block', () => {
    // Regression check: single-item-in-list selection should still use the
    // <li> as blockEl (preserves existing behavior for in-list-item selections).
    const writeEl = document.createElement('div')
    writeEl.id = 'write'
    const ul = document.createElement('ul')
    ul.setAttribute('mdtype', 'list')
    ul.setAttribute('cid', 'ul1')
    const li = document.createElement('li')
    li.setAttribute('mdtype', 'list_item')
    li.setAttribute('cid', 'li1')
    li.appendChild(document.createTextNode('hello'))
    ul.appendChild(li)
    writeEl.appendChild(ul)

    ;(globalThis as Record<string, unknown>).File = {
      editor: {
        nodeMap: {
          allNodes: new Map<string, { toMark: () => string }>([
            ['ul1', { toMark: () => '* hello' }],
            ['li1', { toMark: () => 'hello' }],
          ]),
        },
      },
    }

    const sel = window.getSelection()!
    const range = document.createRange()
    range.setStart(li.firstChild!, 1)
    range.setEnd(li.firstChild!, 4)
    sel.removeAllRanges()
    sel.addRange(range)

    const result = mapSelectionToSource(sel, writeEl)
    expect(result).not.toBeNull()
    expect(result!.targetExact).toBe('ell')
  })

  it('uses top-level <table> when selection crosses two cells in the same row', () => {
    // Sub-block crossing within a table — same fix applies.
    const writeEl = document.createElement('div')
    writeEl.id = 'write'
    const table = document.createElement('table')
    table.setAttribute('mdtype', 'table')
    table.setAttribute('cid', 't1')
    const tr = document.createElement('tr')
    tr.setAttribute('mdtype', 'table_row')
    tr.setAttribute('cid', 'r1')
    const td1 = document.createElement('td')
    td1.setAttribute('mdtype', 'table_cell')
    td1.setAttribute('cid', 'c1')
    td1.appendChild(document.createTextNode('Alice'))
    const td2 = document.createElement('td')
    td2.setAttribute('mdtype', 'table_cell')
    td2.setAttribute('cid', 'c2')
    td2.appendChild(document.createTextNode('120'))
    tr.appendChild(td1)
    tr.appendChild(td2)
    table.appendChild(tr)
    writeEl.appendChild(table)

    const tableMd = '| Alice | 120 |'
    ;(globalThis as Record<string, unknown>).File = {
      editor: {
        nodeMap: {
          allNodes: new Map<string, { toMark: () => string }>([
            ['t1', { toMark: () => tableMd }],
            ['r1', { toMark: () => '' }],
            ['c1', { toMark: () => 'Alice' }],
            ['c2', { toMark: () => '120' }],
          ]),
        },
      },
    }

    const sel = window.getSelection()!
    const range = document.createRange()
    range.setStart(td1.firstChild!, 0)
    range.setEnd(td2.firstChild!, 3)
    sel.removeAllRanges()
    sel.addRange(range)

    const result = mapSelectionToSource(sel, writeEl)
    expect(result).not.toBeNull()
    expect(result!.targetExact).toContain('Alice')
    expect(result!.targetExact).toContain('120')
  })

  it('uses top-level <table> when selection crosses cells in different rows', () => {
    const writeEl = document.createElement('div')
    writeEl.id = 'write'
    const table = document.createElement('table')
    table.setAttribute('mdtype', 'table')
    table.setAttribute('cid', 't1')

    const mkRow = (rid: string, cells: Array<[string, string]>) => {
      const tr = document.createElement('tr')
      tr.setAttribute('mdtype', 'table_row')
      tr.setAttribute('cid', rid)
      for (const [cid, text] of cells) {
        const td = document.createElement('td')
        td.setAttribute('mdtype', 'table_cell')
        td.setAttribute('cid', cid)
        td.appendChild(document.createTextNode(text))
        tr.appendChild(td)
      }
      return tr
    }

    const r1 = mkRow('r1', [['c1', 'Alice'], ['c2', '120']])
    const r2 = mkRow('r2', [['c3', 'Bob'], ['c4', '80']])
    table.appendChild(r1)
    table.appendChild(r2)
    writeEl.appendChild(table)

    ;(globalThis as Record<string, unknown>).File = {
      editor: {
        nodeMap: {
          allNodes: new Map<string, { toMark: () => string }>([
            ['t1', { toMark: () => '| Alice | 120 |\n| Bob | 80 |' }],
            ['r1', { toMark: () => '' }],
            ['r2', { toMark: () => '' }],
            ['c1', { toMark: () => 'Alice' }],
            ['c2', { toMark: () => '120' }],
            ['c3', { toMark: () => 'Bob' }],
            ['c4', { toMark: () => '80' }],
          ]),
        },
      },
    }

    // Select from "Alice" (row 1) to "Bob" (row 2)
    const aliceText = (r1.firstChild as HTMLElement).firstChild!
    const bobText = (r2.firstChild as HTMLElement).firstChild!
    const sel = window.getSelection()!
    const range = document.createRange()
    range.setStart(aliceText, 0)
    range.setEnd(bobText, 3)
    sel.removeAllRanges()
    sel.addRange(range)

    const result = mapSelectionToSource(sel, writeEl)
    expect(result).not.toBeNull()
    expect(result!.targetExact).toContain('Alice')
    expect(result!.targetExact).toContain('Bob')
  })

  it('uses top-level <blockquote> when selection crosses two child paragraphs', () => {
    const writeEl = document.createElement('div')
    writeEl.id = 'write'
    const bq = document.createElement('blockquote')
    bq.setAttribute('mdtype', 'blockquote')
    bq.setAttribute('cid', 'bq1')
    const p1 = document.createElement('p')
    p1.setAttribute('mdtype', 'paragraph')
    p1.setAttribute('cid', 'p1')
    p1.appendChild(document.createTextNode('first quote'))
    const p2 = document.createElement('p')
    p2.setAttribute('mdtype', 'paragraph')
    p2.setAttribute('cid', 'p2')
    p2.appendChild(document.createTextNode('second quote'))
    bq.appendChild(p1)
    bq.appendChild(p2)
    writeEl.appendChild(bq)

    ;(globalThis as Record<string, unknown>).File = {
      editor: {
        nodeMap: {
          allNodes: new Map<string, { toMark: () => string }>([
            ['bq1', { toMark: () => '> first quote\n>\n> second quote' }],
            ['p1', { toMark: () => 'first quote' }],
            ['p2', { toMark: () => 'second quote' }],
          ]),
        },
      },
    }

    const sel = window.getSelection()!
    const range = document.createRange()
    range.setStart(p1.firstChild!, 0)
    range.setEnd(p2.firstChild!, 12)
    sel.removeAllRanges()
    sel.addRange(range)

    const result = mapSelectionToSource(sel, writeEl)
    expect(result).not.toBeNull()
    expect(result!.targetExact).toContain('first quote')
    expect(result!.targetExact).toContain('second quote')
  })

  it('uses outermost <ul> when selection crosses parent and nested-child list items', () => {
    // Nested list: outer <ul> > <li>parent<ul><li>child</li></ul></li>
    // Selecting from "parent" text into "child" text — topLevelOf walks all
    // the way to the outermost <ul>.
    const writeEl = document.createElement('div')
    writeEl.id = 'write'
    const outerUl = document.createElement('ul')
    outerUl.setAttribute('mdtype', 'list')
    outerUl.setAttribute('cid', 'ul1')
    const outerLi = document.createElement('li')
    outerLi.setAttribute('mdtype', 'list_item')
    outerLi.setAttribute('cid', 'li1')
    outerLi.appendChild(document.createTextNode('parent'))
    const innerUl = document.createElement('ul')
    innerUl.setAttribute('mdtype', 'list')
    innerUl.setAttribute('cid', 'ul2')
    const innerLi = document.createElement('li')
    innerLi.setAttribute('mdtype', 'list_item')
    innerLi.setAttribute('cid', 'li2')
    innerLi.appendChild(document.createTextNode('child'))
    innerUl.appendChild(innerLi)
    outerLi.appendChild(innerUl)
    outerUl.appendChild(outerLi)
    writeEl.appendChild(outerUl)

    ;(globalThis as Record<string, unknown>).File = {
      editor: {
        nodeMap: {
          allNodes: new Map<string, { toMark: () => string }>([
            ['ul1', { toMark: () => '* parent\n  * child' }],
            ['li1', { toMark: () => 'parent\n  * child' }],
            ['ul2', { toMark: () => '* child' }],
            ['li2', { toMark: () => 'child' }],
          ]),
        },
      },
    }

    const parentText = outerLi.firstChild!
    const childText = innerLi.firstChild!
    const sel = window.getSelection()!
    const range = document.createRange()
    range.setStart(parentText, 0)
    range.setEnd(childText, 5)
    sel.removeAllRanges()
    sel.addRange(range)

    const result = mapSelectionToSource(sel, writeEl)
    expect(result).not.toBeNull()
    expect(result!.targetExact).toContain('parent')
    expect(result!.targetExact).toContain('child')
  })
})
