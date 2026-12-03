// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  LATEST_FIXTURE,
  findScenarioBlock,
  findScenarioBlocks,
  getFullMarkdown,
  loadFixture,
  mockBlockFromFixture,
  populateNodeMap,
  setupWritingArea,
  type BlockFixture,
} from '../fixture-loader'

beforeEach(() => {
  document.body.innerHTML = ''
  delete (globalThis as Record<string, unknown>).File
})

afterEach(() => {
  document.body.innerHTML = ''
  delete (globalThis as Record<string, unknown>).File
})

describe('loadFixture', () => {
  it('returns a non-empty array for the latest committed fixture', () => {
    const fixtures = loadFixture()
    expect(Array.isArray(fixtures)).toBe(true)
    expect(fixtures.length).toBeGreaterThan(0)
  })

  it('returns the same array for explicit latest version and default', () => {
    const a = loadFixture()
    const b = loadFixture(LATEST_FIXTURE)
    expect(a).toEqual(b)
  })

  it('produces blocks with all required BlockFixture fields', () => {
    const [block] = loadFixture()
    expect(block).toBeDefined()
    expect(typeof block.mdtype).toBe('string')
    expect(typeof block.cid).toBe('string')
    expect(typeof block.toMark).toBe('string')
    expect(typeof block.getBlockText).toBe('string')
    expect(typeof block.textContent).toBe('string')
    expect(Array.isArray(block.treeWalkerNodes)).toBe(true)
    expect(typeof block.innerHTML).toBe('string')
    expect(typeof block.isTopLevel).toBe('boolean')
  })

  it('throws a helpful error for unknown versions', () => {
    expect(() => loadFixture('99.99.99')).toThrow(/Fixture file not found/)
    expect(() => loadFixture('99.99.99')).toThrow(/Available versions/)
  })

  it('completes in <50ms (perf gate for the test suite)', () => {
    // First call may incur module cache + parse cost; warm it up before timing.
    loadFixture()
    const start = performance.now()
    loadFixture()
    const elapsed = performance.now() - start
    expect(elapsed).toBeLessThan(50)
  })
})

describe('findScenarioBlock', () => {
  let fixtures: BlockFixture[]
  beforeEach(() => {
    fixtures = loadFixture()
  })

  it('returns the next non-heading block after a scenario heading', () => {
    const block = findScenarioBlock(fixtures, 'bold-mid-paragraph')
    expect(block.mdtype).toBe('paragraph')
    expect(block.toMark).toContain('**bold**')
  })

  it('matches scenarios that contain the literal text in another scenario name', () => {
    // bold-italic-nested vs bold-mid-paragraph should not collide.
    const a = findScenarioBlock(fixtures, 'bold-mid-paragraph')
    const b = findScenarioBlock(fixtures, 'bold-italic-nested')
    expect(a.toMark).not.toBe(b.toMark)
    expect(b.toMark).toContain('*italic*')
  })

  it('throws with a helpful message when the scenario is missing', () => {
    expect(() => findScenarioBlock(fixtures, 'no-such-scenario')).toThrow(
      /Scenario not found.*'no-such-scenario'/
    )
    expect(() => findScenarioBlock(fixtures, 'no-such-scenario')).toThrow(
      /Known scenarios:/
    )
  })

  it('returns the heading block itself when no content block follows before the next scenario', () => {
    // Construct a synthetic fixture array where 'lonely' has no content.
    const synthetic: BlockFixture[] = [
      makeHeading('## scenario: lonely\n'),
      makeHeading('## scenario: next\n'),
      makeParagraph('content'),
    ]
    const block = findScenarioBlock(synthetic, 'lonely')
    expect(block.mdtype).toBe('heading')
    expect(block.toMark).toBe('## scenario: lonely\n')
  })
})

describe('findScenarioBlocks', () => {
  let fixtures: BlockFixture[]
  beforeEach(() => {
    fixtures = loadFixture()
  })

  it('returns every block belonging to a multi-block scenario', () => {
    const blocks = findScenarioBlocks(fixtures, 'cross-block-3-paragraphs')
    expect(blocks.length).toBe(3)
    expect(blocks.every(b => b.mdtype === 'paragraph')).toBe(true)
    expect(blocks[0].toMark).toContain('First paragraph')
    expect(blocks[2].toMark).toContain('Third paragraph')
  })

  it('returns a single-element array for a one-block scenario', () => {
    const blocks = findScenarioBlocks(fixtures, 'bold-mid-paragraph')
    expect(blocks.length).toBe(1)
    expect(blocks[0].mdtype).toBe('paragraph')
  })

  it('throws when scenario is missing', () => {
    expect(() => findScenarioBlocks(fixtures, 'missing')).toThrow(/Scenario not found/)
  })
})

describe('mockBlockFromFixture', () => {
  it('builds a block element with mdtype/cid attributes and innerHTML', () => {
    const fixtures = loadFixture()
    const block = findScenarioBlock(fixtures, 'bold-mid-paragraph')
    const { blockEl, cid } = mockBlockFromFixture(block)

    expect(cid).toBe(block.cid)
    expect(blockEl.getAttribute('mdtype')).toBe('paragraph')
    expect(blockEl.getAttribute('cid')).toBe(block.cid)
    expect(blockEl.querySelector('strong')?.textContent).toBe('bold')
  })

  it('drops the partial tag that ends a truncated innerHTML snapshot', () => {
    const block = findScenarioBlock(loadFixture('1.14.18'), 'fenced-code-block')
    expect(block.innerHTML.endsWith('\u2026')).toBe(true)
    const { blockEl } = mockBlockFromFixture(block)

    expect(blockEl.textContent).toBe(block.textContent)
  })

  it('registers a nodeMap entry whose toMark/getDisplayText/getBlockText are functions', () => {
    const fixtures = loadFixture()
    const block = findScenarioBlock(fixtures, 'bold-mid-paragraph')
    mockBlockFromFixture(block)

    const win = window as unknown as Record<string, any>
    const node = win.File.editor.nodeMap.allNodes.get(block.cid)
    expect(typeof node.toMark).toBe('function')
    expect(typeof node.getDisplayText).toBe('function')
    expect(typeof node.getBlockText).toBe('function')
    expect(node.toMark()).toBe(block.toMark)
    expect(node.getBlockText()).toBe(block.getBlockText)
  })

  it('preserves prior nodeMap entries when called multiple times', () => {
    const fixtures = loadFixture()
    const a = findScenarioBlock(fixtures, 'bold-mid-paragraph')
    const b = findScenarioBlock(fixtures, 'italic-mid-paragraph')
    mockBlockFromFixture(a)
    mockBlockFromFixture(b)

    const allNodes = (window as unknown as Record<string, any>).File.editor.nodeMap.allNodes
    expect(allNodes.has(a.cid)).toBe(true)
    expect(allNodes.has(b.cid)).toBe(true)
  })
})

describe('getFullMarkdown', () => {
  it('joins every block toMark with newline separators', () => {
    const fixtures = loadFixture()
    const md = getFullMarkdown(fixtures)
    // Should contain content from multiple distinct scenarios.
    expect(md).toContain('**bold**')
    expect(md).toContain('*italic*')
    expect(md).toContain('`code`')
    expect(md).toContain('## scenario: bold-mid-paragraph')
  })

  it('returns empty string for empty fixture array', () => {
    expect(getFullMarkdown([])).toBe('')
  })
})

describe('populateNodeMap', () => {
  it('populates window.File.editor.nodeMap.allNodes with every block', () => {
    const fixtures = loadFixture()
    populateNodeMap(fixtures)

    const allNodes = (window as unknown as Record<string, any>).File.editor.nodeMap.allNodes
    expect(allNodes).toBeInstanceOf(Map)
    expect(allNodes.size).toBe(fixtures.length)
    for (const block of fixtures) {
      expect(allNodes.has(block.cid)).toBe(true)
    }
  })

  it('replaces any existing allNodes Map', () => {
    const win = window as unknown as Record<string, any>
    win.File = { editor: { nodeMap: { allNodes: new Map([['stale', { toMark: () => 'x' }]]) } } }

    populateNodeMap(loadFixture())
    expect(win.File.editor.nodeMap.allNodes.has('stale')).toBe(false)
  })
})

describe('setupWritingArea', () => {
  it('creates a #write div containing every block as a child element', () => {
    const fixtures = loadFixture()
    const blocks = findScenarioBlocks(fixtures, 'cross-block-3-paragraphs')
    const { writingArea, blockEls } = setupWritingArea(blocks)

    expect(writingArea.id).toBe('write')
    expect(writingArea.parentElement).toBe(document.body)
    expect(writingArea.children.length).toBe(blocks.length)
    expect(blockEls.size).toBe(blocks.length)
    for (const block of blocks) {
      const el = blockEls.get(block.cid)
      expect(el).toBeDefined()
      expect(el!.parentElement).toBe(writingArea)
      expect(el!.getAttribute('cid')).toBe(block.cid)
      expect(el!.getAttribute('mdtype')).toBe(block.mdtype)
    }
  })

  it('preserves document order: writingArea.children matches the input array', () => {
    const fixtures = loadFixture()
    const blocks = findScenarioBlocks(fixtures, 'cross-block-3-paragraphs')
    const { writingArea } = setupWritingArea(blocks)

    const cidsInDom = Array.from(writingArea.children).map(c => c.getAttribute('cid'))
    expect(cidsInDom).toEqual(blocks.map(b => b.cid))
  })

  it('populates nodeMap with every block CID', () => {
    const fixtures = loadFixture()
    const blocks = findScenarioBlocks(fixtures, 'cross-block-3-paragraphs')
    setupWritingArea(blocks)

    const allNodes = (window as unknown as Record<string, any>).File.editor.nodeMap.allNodes
    expect(allNodes.size).toBe(blocks.length)
    for (const block of blocks) {
      const node = allNodes.get(block.cid)
      expect(typeof node.toMark).toBe('function')
      expect(node.toMark()).toBe(block.toMark)
    }
  })

  it('mocks getMarkdown() to return the concatenated block toMarks', () => {
    const fixtures = loadFixture()
    const blocks = findScenarioBlocks(fixtures, 'cross-block-3-paragraphs')
    setupWritingArea(blocks)

    const getMd = (window as unknown as Record<string, any>).File.editor.getMarkdown
    expect(typeof getMd).toBe('function')
    expect(getMd()).toBe(getFullMarkdown(blocks))
  })

  it('makes top-level [mdtype][cid] children discoverable via querySelectorAll', () => {
    const fixtures = loadFixture()
    // Pick a multi-block range that actually contains top-level blocks.
    const blocks = findScenarioBlocks(fixtures, 'cross-block-3-paragraphs')
    const { writingArea } = setupWritingArea(blocks)

    const found = writingArea.querySelectorAll('[mdtype][cid]')
    expect(found.length).toBeGreaterThanOrEqual(blocks.length)
  })
})

// ---- helpers ----

function makeHeading(toMark: string): BlockFixture {
  return {
    mdtype: 'heading',
    cid: 'h-' + Math.random().toString(36).slice(2),
    toMark,
    getDisplayText: null,
    getBlockText: toMark.replace(/^#+\s*/, '').replace(/\n.*$/s, ''),
    textContent: toMark.replace(/^#+\s*/, '').replace(/\n.*$/s, ''),
    treeWalkerNodes: [],
    innerHTML: '',
    isTopLevel: true,
    parentMdtype: null,
  }
}

function makeParagraph(text: string): BlockFixture {
  return {
    mdtype: 'paragraph',
    cid: 'p-' + Math.random().toString(36).slice(2),
    toMark: `${text}\n`,
    getDisplayText: null,
    getBlockText: text,
    textContent: text,
    treeWalkerNodes: [],
    innerHTML: '',
    isTopLevel: true,
    parentMdtype: null,
  }
}
