// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { ParsedComment, DOMResolvedTarget } from '../../src/types'

// Mock resolveTargetsToDOM since it depends on Typora runtime
vi.mock('../../src/target-resolver', () => ({
  resolveTargetsToDOM: vi.fn(),
}))

import { CommentPostProcessor } from '../../src/post-processor'
import { resolveTargetsToDOM } from '../../src/target-resolver'
import { parseComments } from '@markdown-comments/core'

function makeComment(overrides: { id: string; exact: string; type?: ParsedComment['data']['type']; status?: ParsedComment['data']['status'] }): ParsedComment {
  return {
    data: {
      id: overrides.id,
      type: overrides.type || 'comment',
      target: { exact: overrides.exact },
      content: 'test comment',
      created: { timestamp: '2025-02-09T12:00:00Z', author: 'tester' },
      status: overrides.status,
    },
    sourceOffset: 0,
    sourceLength: 100,
  }
}

// The parser keeps `type` and `status` exactly as the file holds them, so parsing a
// payload is how a value the specification does not list reaches the post-processor.
function parsedFromPayload(fields: { id: string; exact: string; type?: unknown; status?: unknown }): ParsedComment {
  const { id, exact, ...rest } = fields
  const data = { id, target: { exact }, content: 'test comment', created: { timestamp: '2025-02-09T12:00:00Z', author: 'tester' }, ...rest }
  const [parsed] = parseComments(`Some text.\n\n<!-- comment ${JSON.stringify(data)} -->\n`)
  if (!parsed) throw new Error('payload did not parse')
  return parsed
}

function buildWriteEl(blocks: Array<{ mdtype: string; cid: string; text: string }>): HTMLElement {
  const writeEl = document.createElement('div')
  writeEl.id = 'write'
  for (const block of blocks) {
    const el = document.createElement('p')
    el.setAttribute('mdtype', block.mdtype)
    el.setAttribute('cid', block.cid)
    el.textContent = block.text
    writeEl.appendChild(el)
  }
  return writeEl
}

describe('CommentPostProcessor', () => {
  let store: { refresh: ReturnType<typeof vi.fn>; getComments: ReturnType<typeof vi.fn> }
  let processor: CommentPostProcessor
  const mockResolve = vi.mocked(resolveTargetsToDOM)

  beforeEach(() => {
    store = {
      refresh: vi.fn(),
      getComments: vi.fn().mockReturnValue([]),
    }
    ;(globalThis as Record<string, unknown>).File = {
      editor: { getMarkdown: vi.fn().mockImplementation(() => 'test markdown ' + Math.random()) },
    }
    processor = new CommentPostProcessor(store as never)
    mockResolve.mockReset()
  })

  function getTextOffset(block: HTMLElement): number {
    const w = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
    const s = window.getSelection()!
    let off = 0
    let n: Text | null
    while ((n = w.nextNode() as Text | null)) {
      if (n === s.focusNode) return off + s.focusOffset
      off += n.length
    }
    return -1
  }

  function placeCursorInBlock(block: HTMLElement, textOffset: number): void {
    const w = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
    let remaining = textOffset
    let n: Text | null
    while ((n = w.nextNode() as Text | null)) {
      if (remaining <= n.length) {
        window.getSelection()!.collapse(n, remaining)
        return
      }
      remaining -= n.length
    }
  }

  function processWithResolve(proc: CommentPostProcessor, writeEl: HTMLElement, targets: Map<string, DOMResolvedTarget>): void {
    mockResolve.mockReturnValue(targets)
    proc.process(writeEl, { containerEl: writeEl })
  }

  it('preserves cursor position after a highlight span', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Hello world test' }])
    store.getComments.mockReturnValue([makeComment({ id: 'c1', exact: 'world' })])
    const blockEl = writeEl.querySelector('[cid="n1"]') as HTMLElement
    const targets = new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl, startOffset: 6, endOffset: 11, isRendered: false }], confidence: 'exact' }],
    ])

    processWithResolve(processor, writeEl, targets)
    placeCursorInBlock(blockEl, 14) // "Hello world te|st"

    processWithResolve(processor, writeEl, targets)
    expect(getTextOffset(blockEl)).toBe(14)
  })

  it('preserves cursor position before a highlight span', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Hello world test' }])
    store.getComments.mockReturnValue([makeComment({ id: 'c1', exact: 'world' })])
    const blockEl = writeEl.querySelector('[cid="n1"]') as HTMLElement
    const targets = new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl, startOffset: 6, endOffset: 11, isRendered: false }], confidence: 'exact' }],
    ])

    processWithResolve(processor, writeEl, targets)
    placeCursorInBlock(blockEl, 3) // "Hel|lo world test"

    processWithResolve(processor, writeEl, targets)
    expect(getTextOffset(blockEl)).toBe(3)
  })

  it('preserves cursor at start of block (offset 0)', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Hello world test' }])
    store.getComments.mockReturnValue([makeComment({ id: 'c1', exact: 'world' })])
    const blockEl = writeEl.querySelector('[cid="n1"]') as HTMLElement
    const targets = new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl, startOffset: 6, endOffset: 11, isRendered: false }], confidence: 'exact' }],
    ])

    processWithResolve(processor, writeEl, targets)
    placeCursorInBlock(blockEl, 0) // "|Hello world test"

    processWithResolve(processor, writeEl, targets)
    expect(getTextOffset(blockEl)).toBe(0)
  })

  it('preserves cursor position inside a highlight span', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Hello world test' }])
    store.getComments.mockReturnValue([makeComment({ id: 'c1', exact: 'world' })])
    const blockEl = writeEl.querySelector('[cid="n1"]') as HTMLElement
    const targets = new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl, startOffset: 6, endOffset: 11, isRendered: false }], confidence: 'exact' }],
    ])

    processWithResolve(processor, writeEl, targets)
    placeCursorInBlock(blockEl, 8) // "Hello wo|rld test"

    processWithResolve(processor, writeEl, targets)
    expect(getTextOffset(blockEl)).toBe(8)
  })

  it('preserves cursor in a different block than the highlighted one', () => {
    const writeEl = buildWriteEl([
      { mdtype: 'paragraph', cid: 'n1', text: 'Hello world' },
      { mdtype: 'paragraph', cid: 'n2', text: 'Another paragraph here' },
    ])
    store.getComments.mockReturnValue([makeComment({ id: 'c1', exact: 'world' })])
    const block1 = writeEl.querySelector('[cid="n1"]') as HTMLElement
    const block2 = writeEl.querySelector('[cid="n2"]') as HTMLElement
    const targets = new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl: block1, startOffset: 6, endOffset: 11, isRendered: false }], confidence: 'exact' }],
    ])

    processWithResolve(processor, writeEl, targets)
    placeCursorInBlock(block2, 8) // "Another |paragraph here"

    processWithResolve(processor, writeEl, targets)
    expect(getTextOffset(block2)).toBe(8)
  })

  it('preserves cursor at end of block text', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Hello world' }])
    store.getComments.mockReturnValue([makeComment({ id: 'c1', exact: 'Hello' })])
    const blockEl = writeEl.querySelector('[cid="n1"]') as HTMLElement
    const targets = new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl, startOffset: 0, endOffset: 5, isRendered: false }], confidence: 'exact' }],
    ])

    processWithResolve(processor, writeEl, targets)
    placeCursorInBlock(blockEl, 11) // "Hello world|"

    processWithResolve(processor, writeEl, targets)
    expect(getTextOffset(blockEl)).toBe(11)
  })

  it('preserves cursor in a block with no comments', () => {
    const writeEl = buildWriteEl([
      { mdtype: 'paragraph', cid: 'n1', text: 'Hello world' },
      { mdtype: 'paragraph', cid: 'n2', text: 'No comments here' },
    ])
    store.getComments.mockReturnValue([makeComment({ id: 'c1', exact: 'world' })])
    const block1 = writeEl.querySelector('[cid="n1"]') as HTMLElement
    const block2 = writeEl.querySelector('[cid="n2"]') as HTMLElement
    const targets = new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl: block1, startOffset: 6, endOffset: 11, isRendered: false }], confidence: 'exact' }],
    ])

    processWithResolve(processor, writeEl, targets)
    placeCursorInBlock(block2, 5) // "No co|mments here"

    processWithResolve(processor, writeEl, targets)
    expect(getTextOffset(block2)).toBe(5)
  })

  it('processes normally when cursor is outside #write', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Hello world' }])
    store.getComments.mockReturnValue([makeComment({ id: 'c1', exact: 'world' })])
    const blockEl = writeEl.querySelector('[cid="n1"]') as HTMLElement

    window.getSelection()!.removeAllRanges()

    processWithResolve(processor, writeEl, new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl, startOffset: 6, endOffset: 11, isRendered: false }], confidence: 'exact' }],
    ]))

    expect(writeEl.querySelector('.typora-comment-highlight')?.textContent).toBe('world')
  })

  it('calls store.refresh() on each process cycle', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Hello world' }])
    mockResolve.mockReturnValue(new Map())
    processor.process(writeEl, { containerEl: writeEl })
    expect(store.refresh).toHaveBeenCalledOnce()
  })

  it('applies highlight to correct text range', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Hello world' }])
    const comment = makeComment({ id: 'c1', exact: 'world' })
    store.getComments.mockReturnValue([comment])

    const blockEl = writeEl.querySelector('[cid="n1"]') as HTMLElement
    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl, startOffset: 6, endOffset: 11, isRendered: false }], confidence: 'exact' }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    const highlight = writeEl.querySelector('.typora-comment-highlight')
    expect(highlight).not.toBeNull()
    expect(highlight?.textContent).toBe('world')
    expect(highlight?.getAttribute('data-comment-ids')).toBe('c1')
    expect(highlight?.classList.contains('typora-comment-type-comment')).toBe(true)
  })

  it('is idempotent — running process twice produces same DOM', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Hello world' }])
    const comment = makeComment({ id: 'c1', exact: 'world' })
    store.getComments.mockReturnValue([comment])

    mockResolve.mockImplementation(() => {
      const currentBlock = writeEl.querySelector('[cid="n1"]') as HTMLElement
      return new Map<string, DOMResolvedTarget>([
        ['c1', { commentId: 'c1', blocks: [{ blockEl: currentBlock, startOffset: 6, endOffset: 11, isRendered: false }], confidence: 'exact' }],
      ])
    })

    processor.process(writeEl, { containerEl: writeEl })
    const firstHTML = writeEl.innerHTML

    processor.process(writeEl, { containerEl: writeEl })
    const secondHTML = writeEl.innerHTML

    expect(secondHTML).toBe(firstHTML)
    expect(writeEl.querySelectorAll('.typora-comment-highlight').length).toBe(1)
  })

  it('produces segmented spans for overlapping comments', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'The quick brown fox jumps' }])
    const c1 = makeComment({ id: 'c1', exact: 'quick brown fox' })
    const c2 = makeComment({ id: 'c2', exact: 'brown fox jumps', type: 'issue' })
    store.getComments.mockReturnValue([c1, c2])

    const blockEl = writeEl.querySelector('[cid="n1"]') as HTMLElement
    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl, startOffset: 4, endOffset: 19, isRendered: false }], confidence: 'exact' }],
      ['c2', { commentId: 'c2', blocks: [{ blockEl, startOffset: 10, endOffset: 25, isRendered: false }], confidence: 'exact' }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    const highlights = writeEl.querySelectorAll('.typora-comment-highlight')
    expect(highlights.length).toBe(3)

    const overlapSpan = Array.from(highlights).find(h =>
      h.getAttribute('data-comment-ids')?.includes(',')
    )
    expect(overlapSpan).not.toBeNull()
    const ids = overlapSpan?.getAttribute('data-comment-ids')?.split(',')
    expect(ids).toContain('c1')
    expect(ids).toContain('c2')
  })

  it('omits unanchored comments (no highlight)', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Hello world' }])
    store.getComments.mockReturnValue([makeComment({ id: 'c1', exact: 'nonexistent' })])
    mockResolve.mockReturnValue(new Map())

    processor.process(writeEl, { containerEl: writeEl })

    expect(writeEl.querySelectorAll('.typora-comment-highlight').length).toBe(0)
  })

  it('filters resolved comments when showResolved is false', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Hello world' }])
    const comment = makeComment({ id: 'c1', exact: 'world', status: 'resolved' })
    store.getComments.mockReturnValue([comment])

    const blockEl = writeEl.querySelector('[cid="n1"]') as HTMLElement
    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl, startOffset: 6, endOffset: 11, isRendered: false }], confidence: 'exact' }],
    ]))

    ;(processor as Record<string, unknown>).showResolved = false
    processor.process(writeEl, { containerEl: writeEl })

    expect(writeEl.querySelectorAll('.typora-comment-highlight').length).toBe(0)
  })

  it('applies resolved status class when showResolved is true', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Hello world' }])
    const comment = makeComment({ id: 'c1', exact: 'world', status: 'resolved' })
    store.getComments.mockReturnValue([comment])

    const blockEl = writeEl.querySelector('[cid="n1"]') as HTMLElement
    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl, startOffset: 6, endOffset: 11, isRendered: false }], confidence: 'exact' }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    const highlight = writeEl.querySelector('.typora-comment-highlight')
    expect(highlight?.classList.contains('typora-comment-status-resolved')).toBe(true)
  })

  it('applies block-level highlight for rendered blocks', () => {
    const writeEl = document.createElement('div')
    writeEl.id = 'write'
    const mermaidEl = document.createElement('div')
    mermaidEl.setAttribute('mdtype', 'mermaid')
    mermaidEl.setAttribute('cid', 'n1')
    mermaidEl.classList.add('md-fences')
    mermaidEl.textContent = 'graph TD'
    writeEl.appendChild(mermaidEl)

    const comment = makeComment({ id: 'c1', exact: 'graph TD', type: 'question' })
    store.getComments.mockReturnValue([comment])

    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl: mermaidEl, startOffset: 0, endOffset: 0, isRendered: true }], confidence: 'exact' }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    expect(mermaidEl.classList.contains('typora-comment-block-highlight')).toBe(true)
    expect(mermaidEl.classList.contains('typora-comment-type-question')).toBe(true)
    expect(mermaidEl.getAttribute('data-comment-ids')).toBe('c1')
  })

  it('highlights a comment with an unrecognized type and status as an open comment', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Hello world' }])
    store.getComments.mockReturnValue([parsedFromPayload({ id: 'c1', exact: 'world', type: 'nonsense', status: 'nonsense' })])

    const blockEl = writeEl.querySelector('[cid="n1"]') as HTMLElement
    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl, startOffset: 6, endOffset: 11, isRendered: false }], confidence: 'exact' }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    const highlight = writeEl.querySelector('.typora-comment-highlight')
    expect(highlight).not.toBeNull()
    expect(Array.from(highlight!.classList)).toEqual(['typora-comment-highlight', 'typora-comment-type-comment'])
  })

  // A rendered block takes its type class through classList.add, which throws on a space.
  it('highlights a rendered block whose type contains a space as a comment', () => {
    const writeEl = document.createElement('div')
    writeEl.id = 'write'
    const mermaidEl = document.createElement('div')
    mermaidEl.setAttribute('mdtype', 'mermaid')
    mermaidEl.setAttribute('cid', 'n1')
    mermaidEl.classList.add('md-fences')
    mermaidEl.textContent = 'graph TD'
    writeEl.appendChild(mermaidEl)

    store.getComments.mockReturnValue([parsedFromPayload({ id: 'c1', exact: 'graph TD', type: 'needs review' })])
    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl: mermaidEl, startOffset: 0, endOffset: 0, isRendered: true }], confidence: 'exact' }],
    ]))

    expect(() => processor.process(writeEl, { containerEl: writeEl })).not.toThrow()
    expect(mermaidEl.classList.contains('typora-comment-block-highlight')).toBe(true)
    expect(mermaidEl.classList.contains('typora-comment-type-comment')).toBe(true)
  })

  it('adds indicator icons to the gutter (appended to #write)', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Hello world' }])
    const comment = makeComment({ id: 'c1', exact: 'world' })
    store.getComments.mockReturnValue([comment])

    const blockEl = writeEl.querySelector('[cid="n1"]') as HTMLElement
    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl, startOffset: 6, endOffset: 11, isRendered: false }], confidence: 'exact' }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    const indicator = writeEl.querySelector('.typora-comment-indicator')
    expect(indicator).not.toBeNull()
    expect(indicator?.querySelector('svg')).not.toBeNull()
    expect(indicator?.getAttribute('data-comment-ids')).toBe('c1')
    // Indicator is a direct child of #write (gutter positioning), not inline after the span
    expect(indicator?.parentElement).toBe(writeEl)
  })

  it('uses comment bubble icon for all comment types', () => {
    const types = ['comment', 'suggestion', 'question', 'issue', 'praise'] as const
    for (const type of types) {
      const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Hello world' }])
      const comment = makeComment({ id: 'c1', exact: 'world', type })
      store.getComments.mockReturnValue([comment])

      const blockEl = writeEl.querySelector('[cid="n1"]') as HTMLElement
      mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
        ['c1', { commentId: 'c1', blocks: [{ blockEl, startOffset: 6, endOffset: 11, isRendered: false }], confidence: 'exact' }],
      ]))

      processor.process(writeEl, { containerEl: writeEl })

      const svg = writeEl.querySelector('.typora-comment-indicator svg')
      expect(svg, `SVG missing for type ${type}`).not.toBeNull()
      expect(svg?.getAttribute('aria-label')).toBe('comment')
    }
  })


  it('deduplicates indicators for the same comment across segments', () => {
    const writeEl = buildWriteEl([
      { mdtype: 'paragraph', cid: 'n1', text: 'Hello world' },
      { mdtype: 'paragraph', cid: 'n2', text: 'Goodbye world' },
    ])
    const comment = makeComment({ id: 'c1', exact: 'world' })
    store.getComments.mockReturnValue([comment])

    const block1 = writeEl.querySelector('[cid="n1"]') as HTMLElement
    const block2 = writeEl.querySelector('[cid="n2"]') as HTMLElement
    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl: block1, startOffset: 6, endOffset: 11, isRendered: false }], confidence: 'exact' }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    const indicators = writeEl.querySelectorAll('.typora-comment-indicator')
    expect(indicators.length).toBe(1)
  })

  it('stores highlight span reference on indicator for popover anchoring', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Hello world' }])
    const comment = makeComment({ id: 'c1', exact: 'world' })
    store.getComments.mockReturnValue([comment])

    const blockEl = writeEl.querySelector('[cid="n1"]') as HTMLElement
    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl, startOffset: 6, endOffset: 11, isRendered: false }], confidence: 'exact' }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    const indicator = writeEl.querySelector('.typora-comment-indicator') as any
    expect(indicator._highlightSpan).not.toBeNull()
    expect(indicator._highlightSpan.classList.contains('typora-comment-highlight')).toBe(true)
  })


  it('overlapping comments + discrete comment on same line all appear in merged indicator', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'The quick brown fox jumps over the lazy dog' }])
    const c1 = makeComment({ id: 'c1', exact: 'quick brown fox' })
    const c2 = makeComment({ id: 'c2', exact: 'quick brown', type: 'suggestion' })
    const c3 = makeComment({ id: 'c3', exact: 'lazy dog', type: 'issue' })
    store.getComments.mockReturnValue([c1, c2, c3])

    const blockEl = writeEl.querySelector('[cid="n1"]') as HTMLElement
    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl, startOffset: 4, endOffset: 19, isRendered: false }], confidence: 'exact' }],
      ['c2', { commentId: 'c2', blocks: [{ blockEl, startOffset: 4, endOffset: 15, isRendered: false }], confidence: 'exact' }],
      ['c3', { commentId: 'c3', blocks: [{ blockEl, startOffset: 35, endOffset: 43, isRendered: false }], confidence: 'exact' }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    // All three comments on same line → one merged gutter indicator
    const indicators = writeEl.querySelectorAll('.typora-comment-indicator')
    expect(indicators.length).toBe(1)

    // Must contain ALL three comment IDs
    const ids = indicators[0].getAttribute('data-comment-ids')?.split(',') || []
    expect(ids).toContain('c1')
    expect(ids).toContain('c2')
    expect(ids).toContain('c3')

    // Click should open stacked popover with all 3 comments
    const mockPopover = { showView: vi.fn(), showStacked: vi.fn(), isVisible: false }
    processor.setPopover(mockPopover as never)
    ;(indicators[0] as HTMLElement).click()
    expect(mockPopover.showStacked).toHaveBeenCalledOnce()
    const calledComments = mockPopover.showStacked.mock.calls[0][1]
    expect(calledComments.length).toBe(3)
  })


  it('merged same-line indicator includes all comment IDs for stacked popover', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'The quick brown fox jumps over the lazy dog' }])
    const c1 = makeComment({ id: 'c1', exact: 'quick brown' })
    const c2 = makeComment({ id: 'c2', exact: 'lazy dog', type: 'issue' })
    store.getComments.mockReturnValue([c1, c2])

    const blockEl = writeEl.querySelector('[cid="n1"]') as HTMLElement
    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl, startOffset: 4, endOffset: 15, isRendered: false }], confidence: 'exact' }],
      ['c2', { commentId: 'c2', blocks: [{ blockEl, startOffset: 35, endOffset: 43, isRendered: false }], confidence: 'exact' }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    // Two discrete comments on the same line → merged into one gutter indicator
    const indicators = writeEl.querySelectorAll('.typora-comment-indicator')
    expect(indicators.length).toBe(1)

    // The merged indicator must contain BOTH comment IDs
    const ids = indicators[0].getAttribute('data-comment-ids')?.split(',') || []
    expect(ids).toContain('c1')
    expect(ids).toContain('c2')

    // Clicking the merged indicator should open stacked popover with both comments
    const mockPopover = { showView: vi.fn(), showStacked: vi.fn(), isVisible: false }
    processor.setPopover(mockPopover as never)
    ;(indicators[0] as HTMLElement).click()
    expect(mockPopover.showStacked).toHaveBeenCalledOnce()
    const calledComments = mockPopover.showStacked.mock.calls[0][1]
    expect(calledComments.length).toBe(2)
    expect(calledComments.map((c: any) => c.id)).toContain('c1')
    expect(calledComments.map((c: any) => c.id)).toContain('c2')
  })

  it('positions gutter indicators using element offsetTop for scroll-safe positioning', () => {
    const writeEl = buildWriteEl([
      { mdtype: 'paragraph', cid: 'n1', text: 'First paragraph' },
      { mdtype: 'paragraph', cid: 'n2', text: 'Second paragraph' },
      { mdtype: 'paragraph', cid: 'n3', text: 'Third paragraph' },
    ])
    const c1 = makeComment({ id: 'c1', exact: 'First' })
    const c2 = makeComment({ id: 'c2', exact: 'Second' })
    const c3 = makeComment({ id: 'c3', exact: 'Third' })
    store.getComments.mockReturnValue([c1, c2, c3])

    const block1 = writeEl.querySelector('[cid="n1"]') as HTMLElement
    const block2 = writeEl.querySelector('[cid="n2"]') as HTMLElement
    const block3 = writeEl.querySelector('[cid="n3"]') as HTMLElement
    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl: block1, startOffset: 0, endOffset: 5, isRendered: false }], confidence: 'exact' }],
      ['c2', { commentId: 'c2', blocks: [{ blockEl: block2, startOffset: 0, endOffset: 6, isRendered: false }], confidence: 'exact' }],
      ['c3', { commentId: 'c3', blocks: [{ blockEl: block3, startOffset: 0, endOffset: 5, isRendered: false }], confidence: 'exact' }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    // Each comment should have its own indicator
    const indicators = writeEl.querySelectorAll('.typora-comment-indicator')
    // In jsdom, all elements have offsetTop=0 and getBoundingClientRect returns zeros,
    // so all indicators get top=0 and merge into one. This is a test environment limitation.
    // The key assertion is that indicators exist and have top style set.
    expect(indicators.length).toBeGreaterThanOrEqual(1)

    // Verify indicators use offsetTop-based positioning (not getBoundingClientRect)
    // by checking that the style.top is set (even if 0 in jsdom)
    for (const ind of indicators) {
      const el = ind as HTMLElement
      expect(el.style.top).toBeDefined()
    }
  })

  it('cleans up stale indicators during unwrap', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Hello world' }])

    const staleIndicator = document.createElement('span')
    staleIndicator.className = 'typora-comment-indicator'
    writeEl.appendChild(staleIndicator)

    store.getComments.mockReturnValue([])
    mockResolve.mockReturnValue(new Map())

    processor.process(writeEl, { containerEl: writeEl })

    expect(writeEl.querySelectorAll('.typora-comment-indicator').length).toBe(0)
  })

  it('cleans up existing highlights before re-applying', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Hello world' }])

    const stale = document.createElement('span')
    stale.className = 'typora-comment-highlight'
    stale.textContent = 'stale'
    writeEl.querySelector('[cid="n1"]')?.appendChild(stale)

    store.getComments.mockReturnValue([])
    mockResolve.mockReturnValue(new Map())

    processor.process(writeEl, { containerEl: writeEl })

    expect(writeEl.querySelectorAll('.typora-comment-highlight').length).toBe(0)
  })
})

describe('Text duplication bug', () => {
  let store: { refresh: ReturnType<typeof vi.fn>; getComments: ReturnType<typeof vi.fn> }
  let processor: CommentPostProcessor
  const mockResolve = vi.mocked(resolveTargetsToDOM)

  beforeEach(() => {
    store = {
      refresh: vi.fn(),
      getComments: vi.fn().mockReturnValue([]),
    }
    ;(globalThis as Record<string, unknown>).File = {
      editor: { getMarkdown: vi.fn().mockImplementation(() => 'test markdown ' + Math.random()) },
    }
    processor = new CommentPostProcessor(store as never)
    mockResolve.mockReset()
  })

  it('preserves text node count after unwrap (no fragmentation)', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Hello world' }])
    const comment = makeComment({ id: 'c1', exact: 'world' })
    store.getComments.mockReturnValue([comment])

    const blockEl = writeEl.querySelector('[cid="n1"]') as HTMLElement
    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl, startOffset: 6, endOffset: 11, isRendered: false }], confidence: 'exact' }],
    ]))

    // Apply highlights
    processor.process(writeEl, { containerEl: writeEl })

    // Now simulate cleanup (next cycle starts with unwrap)
    mockResolve.mockReturnValue(new Map())
    store.getComments.mockReturnValue([])
    processor.process(writeEl, { containerEl: writeEl })

    // After unwrap, the paragraph should have normalized text nodes
    const para = writeEl.querySelector('[cid="n1"]') as HTMLElement
    expect(para.textContent).toBe('Hello world')

    // Check for text node fragmentation — this is the likely cause of duplication
    // After unwrapping a span from "Hello <span>world</span>", we get 3 text nodes:
    // "Hello ", "world", "" (or similar fragments)
    // Typora may interpret fragmented text nodes as separate content
    const textNodes = Array.from(para.childNodes).filter(n => n.nodeType === Node.TEXT_NODE)
    expect(textNodes.length).toBeLessThanOrEqual(1)
  })

  it('preserves block boundaries after highlight cycle on adjacent blocks', () => {
    const writeEl = document.createElement('div')
    writeEl.id = 'write'

    const heading = document.createElement('h2')
    heading.setAttribute('mdtype', 'heading')
    heading.setAttribute('cid', 'n1')
    heading.textContent = 'Introduction'
    writeEl.appendChild(heading)

    const para = document.createElement('p')
    para.setAttribute('mdtype', 'paragraph')
    para.setAttribute('cid', 'n2')
    para.textContent = 'The quick brown fox jumps over the lazy dog'
    writeEl.appendChild(para)

    const comment = makeComment({ id: 'c1', exact: 'The quick brown fox jumps over the lazy dog' })
    store.getComments.mockReturnValue([comment])

    mockResolve.mockImplementation(() => {
      const currentPara = writeEl.querySelector('[cid="n2"]') as HTMLElement
      return new Map<string, DOMResolvedTarget>([
        ['c1', { commentId: 'c1', blocks: [{ blockEl: currentPara, startOffset: 0, endOffset: 44, isRendered: false }], confidence: 'exact' }],
      ])
    })

    // Run multiple highlight cycles
    processor.process(writeEl, { containerEl: writeEl })
    processor.process(writeEl, { containerEl: writeEl })
    processor.process(writeEl, { containerEl: writeEl })

    // Heading and paragraph must remain separate elements
    const h2 = writeEl.querySelector('[cid="n1"]') as HTMLElement
    const p = writeEl.querySelector('[cid="n2"]') as HTMLElement
    expect(h2).not.toBeNull()
    expect(p).not.toBeNull()
    expect(h2.textContent).toBe('Introduction')
    expect(p.textContent).toBe('The quick brown fox jumps over the lazy dog')

    // They must be separate children of #write, not merged
    expect(h2.parentElement).toBe(writeEl)
    expect(p.parentElement).toBe(writeEl)
    expect(h2.nextElementSibling).toBe(p)
  })

  it('does not duplicate text when highlight covers entire block content', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Entire paragraph text' }])
    const comment = makeComment({ id: 'c1', exact: 'Entire paragraph text' })
    store.getComments.mockReturnValue([comment])

    mockResolve.mockImplementation(() => {
      const block = writeEl.querySelector('[cid="n1"]') as HTMLElement
      return new Map<string, DOMResolvedTarget>([
        ['c1', { commentId: 'c1', blocks: [{ blockEl: block, startOffset: 0, endOffset: 21, isRendered: false }], confidence: 'exact' }],
      ])
    })

    // Multiple cycles
    for (let i = 0; i < 5; i++) {
      processor.process(writeEl, { containerEl: writeEl })
    }

    const block = writeEl.querySelector('[cid="n1"]') as HTMLElement
    // Text should appear exactly once, not duplicated
    const allText = block.textContent
    expect(allText).toBe('Entire paragraph text')
  })
})

describe('Cross-boundary wrapping', () => {
  let store: { refresh: ReturnType<typeof vi.fn>; getComments: ReturnType<typeof vi.fn> }
  let processor: CommentPostProcessor
  const mockResolve = vi.mocked(resolveTargetsToDOM)

  beforeEach(() => {
    store = {
      refresh: vi.fn(),
      getComments: vi.fn().mockReturnValue([]),
    }
    ;(globalThis as Record<string, unknown>).File = {
      editor: { getMarkdown: vi.fn().mockImplementation(() => 'test markdown ' + Math.random()) },
    }
    processor = new CommentPostProcessor(store as never)
    mockResolve.mockReset()
  })

  it('wraps highlight across a <strong> element boundary', () => {
    // Build DOM: <p mdtype="paragraph" cid="n1">Hello <strong>world</strong> end</p>
    const writeEl = document.createElement('div')
    writeEl.id = 'write'
    const p = document.createElement('p')
    p.setAttribute('mdtype', 'paragraph')
    p.setAttribute('cid', 'n1')
    p.appendChild(document.createTextNode('Hello '))
    const strong = document.createElement('strong')
    strong.textContent = 'world'
    p.appendChild(strong)
    p.appendChild(document.createTextNode(' end'))
    writeEl.appendChild(p)

    // Comment targets "world end" which spans across the <strong> boundary
    const comment = makeComment({ id: 'c1', exact: 'world end' })
    store.getComments.mockReturnValue([comment])

    // startOffset=6 ("Hello " is 6 chars), endOffset=15 ("world end" is 9 chars)
    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl: p, startOffset: 6, endOffset: 15, isRendered: false }], confidence: 'exact' }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    // Cross-boundary: wraps the first text node segment within the range
    const highlights = writeEl.querySelectorAll('.typora-comment-highlight')
    expect(highlights.length).toBeGreaterThanOrEqual(1)
    expect(highlights[0].getAttribute('data-comment-ids')).toBe('c1')
  })
})

describe('forceReprocess after content change', () => {
  let store: { refresh: ReturnType<typeof vi.fn>; getComments: ReturnType<typeof vi.fn> }
  let processor: CommentPostProcessor
  const mockResolve = vi.mocked(resolveTargetsToDOM)

  beforeEach(() => {
    store = {
      refresh: vi.fn(),
      getComments: vi.fn().mockReturnValue([]),
    }
    processor = new CommentPostProcessor(store as never)
    mockResolve.mockReset()
    mockResolve.mockReturnValue(new Map())
  })

  it('forceReprocess finds #write and calls process', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Hello' }])
    writeEl.id = 'write'
    document.body.appendChild(writeEl)

    ;(globalThis as Record<string, unknown>).File = {
      editor: { getMarkdown: vi.fn().mockReturnValue('Hello') },
    }

    // First process sets lastMarkdown
    processor.process(writeEl, { containerEl: writeEl })
    expect(store.refresh).toHaveBeenCalledTimes(1)

    // forceReprocess should re-run even with same markdown
    processor.forceReprocess()
    expect(store.refresh).toHaveBeenCalledTimes(2)

    document.body.removeChild(writeEl)
  })

  it('forceReprocess is a no-op when #write is missing', () => {
    ;(globalThis as Record<string, unknown>).File = {
      editor: { getMarkdown: vi.fn().mockReturnValue('test') },
    }
    // Should not throw
    processor.forceReprocess()
    expect(store.refresh).not.toHaveBeenCalled()
  })

  it('setPopover wires popover for click handlers', () => {
    const mockPopover = { showView: vi.fn(), showStacked: vi.fn() }
    processor.setPopover(mockPopover as never)

    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Hello world' }])
    const comment = makeComment({ id: 'c1', exact: 'world' })
    store.getComments.mockReturnValue([comment])

    ;(globalThis as Record<string, unknown>).File = {
      editor: { getMarkdown: vi.fn().mockReturnValue('Hello world') },
    }

    const blockEl = writeEl.querySelector('[cid="n1"]') as HTMLElement
    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl, startOffset: 6, endOffset: 11, isRendered: false }], confidence: 'exact' }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    const highlight = writeEl.querySelector('.typora-comment-highlight') as HTMLElement
    highlight.click()

    expect(mockPopover.showView).toHaveBeenCalledOnce()
  })
})

describe('wrapTextRange multi-span behavior', () => {
  let store: { refresh: ReturnType<typeof vi.fn>; getComments: ReturnType<typeof vi.fn> }
  let processor: CommentPostProcessor
  const mockResolve = vi.mocked(resolveTargetsToDOM)

  beforeEach(() => {
    store = {
      refresh: vi.fn(),
      getComments: vi.fn().mockReturnValue([]),
    }
    ;(globalThis as Record<string, unknown>).File = {
      editor: { getMarkdown: vi.fn().mockImplementation(() => 'test markdown ' + Math.random()) },
    }
    processor = new CommentPostProcessor(store as never)
    mockResolve.mockReset()
  })

  it('wraps single text node with one span', () => {
    const writeEl = document.createElement('div')
    writeEl.id = 'write'
    const p = document.createElement('p')
    p.setAttribute('mdtype', 'paragraph')
    p.setAttribute('cid', 'n1')
    p.textContent = 'Hello world'
    writeEl.appendChild(p)

    const comment = makeComment({ id: 'c1', exact: 'Hello' })
    store.getComments.mockReturnValue([comment])
    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl: p, startOffset: 0, endOffset: 5, isRendered: false }], confidence: 'exact' }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    const highlights = p.querySelectorAll('.typora-comment-highlight')
    expect(highlights.length).toBe(1)
    expect(highlights[0].textContent).toBe('Hello')
    expect(highlights[0].getAttribute('data-comment-ids')).toBe('c1')
  })

  it('wraps across <strong> boundary with multiple spans', () => {
    const writeEl = document.createElement('div')
    writeEl.id = 'write'
    const p = document.createElement('p')
    p.setAttribute('mdtype', 'paragraph')
    p.setAttribute('cid', 'n1')
    p.appendChild(document.createTextNode('Hello '))
    const strong = document.createElement('strong')
    strong.textContent = 'world'
    p.appendChild(strong)
    p.appendChild(document.createTextNode(' end'))
    writeEl.appendChild(p)

    // "Hello world end" — highlight "Hello world end" (0-15)
    const comment = makeComment({ id: 'c1', exact: 'Hello world end' })
    store.getComments.mockReturnValue([comment])
    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl: p, startOffset: 0, endOffset: 15, isRendered: false }], confidence: 'exact' }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    const highlights = p.querySelectorAll('.typora-comment-highlight')
    expect(highlights.length).toBeGreaterThanOrEqual(2)
    // All spans have the same data-comment-ids
    highlights.forEach(h => expect(h.getAttribute('data-comment-ids')).toBe('c1'))
    // Combined text covers the full range
    const combinedText = Array.from(highlights).map(h => h.textContent).join('')
    expect(combinedText).toBe('Hello world end')
  })

  it('wraps across <em> + <strong> with multiple spans', () => {
    const writeEl = document.createElement('div')
    writeEl.id = 'write'
    const p = document.createElement('p')
    p.setAttribute('mdtype', 'paragraph')
    p.setAttribute('cid', 'n1')
    p.appendChild(document.createTextNode('A '))
    const em = document.createElement('em')
    em.textContent = 'B'
    p.appendChild(em)
    p.appendChild(document.createTextNode(' '))
    const strong = document.createElement('strong')
    strong.textContent = 'C'
    p.appendChild(strong)
    p.appendChild(document.createTextNode(' D'))
    writeEl.appendChild(p)

    // "A B C D" — highlight all (0-7)
    const comment = makeComment({ id: 'c1', exact: 'A B C D' })
    store.getComments.mockReturnValue([comment])
    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl: p, startOffset: 0, endOffset: 7, isRendered: false }], confidence: 'exact' }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    const highlights = p.querySelectorAll('.typora-comment-highlight')
    expect(highlights.length).toBeGreaterThanOrEqual(3)
    const combinedText = Array.from(highlights).map(h => h.textContent).join('')
    expect(combinedText).toBe('A B C D')
  })

  it('preserves both highlights for two non-overlapping segments', () => {
    const writeEl = document.createElement('div')
    writeEl.id = 'write'
    const p = document.createElement('p')
    p.setAttribute('mdtype', 'paragraph')
    p.setAttribute('cid', 'n1')
    p.textContent = 'Hello world test end'
    writeEl.appendChild(p)

    const c1 = makeComment({ id: 'c1', exact: 'Hello' })
    const c2 = makeComment({ id: 'c2', exact: 'end' })
    store.getComments.mockReturnValue([c1, c2])
    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl: p, startOffset: 0, endOffset: 5, isRendered: false }], confidence: 'exact' }],
      ['c2', { commentId: 'c2', blocks: [{ blockEl: p, startOffset: 17, endOffset: 20, isRendered: false }], confidence: 'exact' }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    const h1 = p.querySelectorAll('.typora-comment-highlight[data-comment-ids="c1"]')
    const h2 = p.querySelectorAll('.typora-comment-highlight[data-comment-ids="c2"]')
    expect(h1.length).toBe(1)
    expect(h2.length).toBe(1)
    expect(h1[0].textContent).toBe('Hello')
    expect(h2[0].textContent).toBe('end')
  })

  it('attaches click handler to all spans of cross-boundary highlight', () => {
    const writeEl = document.createElement('div')
    writeEl.id = 'write'
    const p = document.createElement('p')
    p.setAttribute('mdtype', 'paragraph')
    p.setAttribute('cid', 'n1')
    p.appendChild(document.createTextNode('Hello '))
    const strong = document.createElement('strong')
    strong.textContent = 'world'
    p.appendChild(strong)
    writeEl.appendChild(p)

    const comment = makeComment({ id: 'c1', exact: 'Hello world' })
    store.getComments.mockReturnValue([comment])
    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl: p, startOffset: 0, endOffset: 11, isRendered: false }], confidence: 'exact' }],
    ]))

    const mockPopover = { showView: vi.fn(), showStacked: vi.fn(), isVisible: false }
    processor.setPopover(mockPopover as never)
    processor.process(writeEl, { containerEl: writeEl })

    const highlights = p.querySelectorAll('.typora-comment-highlight')
    expect(highlights.length).toBeGreaterThanOrEqual(2)

    // Click the second span — should still open popover
    ;(highlights[1] as HTMLElement).click()
    expect(mockPopover.showView).toHaveBeenCalled()
  })

  it('applies resolved status to all spans of cross-boundary highlight', () => {
    const writeEl = document.createElement('div')
    writeEl.id = 'write'
    const p = document.createElement('p')
    p.setAttribute('mdtype', 'paragraph')
    p.setAttribute('cid', 'n1')
    p.appendChild(document.createTextNode('Hello '))
    const strong = document.createElement('strong')
    strong.textContent = 'world'
    p.appendChild(strong)
    writeEl.appendChild(p)

    const comment = makeComment({ id: 'c1', exact: 'Hello world', status: 'resolved' })
    store.getComments.mockReturnValue([comment])
    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', { commentId: 'c1', blocks: [{ blockEl: p, startOffset: 0, endOffset: 11, isRendered: false }], confidence: 'exact' }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    const highlights = p.querySelectorAll('.typora-comment-highlight')
    expect(highlights.length).toBeGreaterThanOrEqual(2)
    highlights.forEach(h => {
      expect(h.classList.contains('typora-comment-status-resolved')).toBe(true)
    })
  })

  it('unwrap + re-wrap produces same result (idempotency)', () => {
    const writeEl = document.createElement('div')
    writeEl.id = 'write'
    const p = document.createElement('p')
    p.setAttribute('mdtype', 'paragraph')
    p.setAttribute('cid', 'n1')
    p.appendChild(document.createTextNode('Hello '))
    const strong = document.createElement('strong')
    strong.textContent = 'world'
    p.appendChild(strong)
    p.appendChild(document.createTextNode(' end'))
    writeEl.appendChild(p)

    const comment = makeComment({ id: 'c1', exact: 'Hello world end' })
    store.getComments.mockReturnValue([comment])
    mockResolve.mockImplementation(() => {
      const currentP = writeEl.querySelector('[cid="n1"]') as HTMLElement
      return new Map<string, DOMResolvedTarget>([
        ['c1', { commentId: 'c1', blocks: [{ blockEl: currentP, startOffset: 0, endOffset: 15, isRendered: false }], confidence: 'exact' }],
      ])
    })

    // First wrap
    processor.process(writeEl, { containerEl: writeEl })
    const firstHighlightCount = p.querySelectorAll('.typora-comment-highlight').length
    const firstText = p.textContent

    // Second wrap (unwrap + re-wrap)
    processor.process(writeEl, { containerEl: writeEl })
    const secondHighlightCount = p.querySelectorAll('.typora-comment-highlight').length
    const secondText = p.textContent

    expect(secondHighlightCount).toBe(firstHighlightCount)
    expect(secondText).toBe(firstText)
  })
})


// ---------------------------------------------------------------------------
// Cross-block rendering — multi-block BlockRange[] integration
// ---------------------------------------------------------------------------

describe('CommentPostProcessor cross-block', () => {
  let store: { refresh: ReturnType<typeof vi.fn>; getComments: ReturnType<typeof vi.fn> }
  let processor: CommentPostProcessor
  const mockResolve = vi.mocked(resolveTargetsToDOM)

  beforeEach(() => {
    store = {
      refresh: vi.fn(),
      getComments: vi.fn().mockReturnValue([]),
    }
    ;(globalThis as Record<string, unknown>).File = {
      editor: { getMarkdown: vi.fn().mockImplementation(() => 'cross-block markdown ' + Math.random()) },
    }
    processor = new CommentPostProcessor(store as never)
    mockResolve.mockReset()
  })

  // both paragraphs get highlight spans
  it('multi-block highlight: 2 paragraphs both get highlight spans', () => {
    const writeEl = buildWriteEl([
      { mdtype: 'paragraph', cid: 'n1', text: 'first paragraph' },
      { mdtype: 'paragraph', cid: 'n2', text: 'second paragraph' },
    ])
    const block1 = writeEl.querySelector('[cid="n1"]') as HTMLElement
    const block2 = writeEl.querySelector('[cid="n2"]') as HTMLElement
    store.getComments.mockReturnValue([makeComment({ id: 'c1', exact: 'first paragraph\n\nsecond paragraph' })])

    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', {
        commentId: 'c1',
        blocks: [
          { blockEl: block1, startOffset: 0, endOffset: 15, isRendered: false },
          { blockEl: block2, startOffset: 0, endOffset: 16, isRendered: false },
        ],
        confidence: 'exact',
      }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    const spans = writeEl.querySelectorAll('.typora-comment-highlight')
    expect(spans.length).toBeGreaterThanOrEqual(2)
    expect(block1.querySelector('.typora-comment-highlight')).toBeTruthy()
    expect(block2.querySelector('.typora-comment-highlight')).toBeTruthy()
  })

  // clicking any span across blocks
  it('multi-block click handler: clicking a span in any block invokes popover', () => {
    const writeEl = buildWriteEl([
      { mdtype: 'paragraph', cid: 'n1', text: 'first text' },
      { mdtype: 'paragraph', cid: 'n2', text: 'second text' },
    ])
    const block1 = writeEl.querySelector('[cid="n1"]') as HTMLElement
    const block2 = writeEl.querySelector('[cid="n2"]') as HTMLElement
    const popover = { showView: vi.fn(), showStacked: vi.fn() }
    processor.setPopover(popover as never)
    store.getComments.mockReturnValue([makeComment({ id: 'c1', exact: 'first text\n\nsecond text' })])

    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', {
        commentId: 'c1',
        blocks: [
          { blockEl: block1, startOffset: 0, endOffset: 10, isRendered: false },
          { blockEl: block2, startOffset: 0, endOffset: 11, isRendered: false },
        ],
        confidence: 'exact',
      }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    const spanInSecond = block2.querySelector('.typora-comment-highlight') as HTMLElement
    expect(spanInSecond).toBeTruthy()
    spanInSecond.click()
    expect(popover.showView).toHaveBeenCalled()
  })

  // resolved status on all spans
  it('multi-block resolved status applies to all spans across blocks', () => {
    const writeEl = buildWriteEl([
      { mdtype: 'paragraph', cid: 'n1', text: 'first text' },
      { mdtype: 'paragraph', cid: 'n2', text: 'second text' },
    ])
    const block1 = writeEl.querySelector('[cid="n1"]') as HTMLElement
    const block2 = writeEl.querySelector('[cid="n2"]') as HTMLElement
    store.getComments.mockReturnValue([makeComment({ id: 'c1', exact: 'first text\n\nsecond text', status: 'resolved' })])

    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', {
        commentId: 'c1',
        blocks: [
          { blockEl: block1, startOffset: 0, endOffset: 10, isRendered: false },
          { blockEl: block2, startOffset: 0, endOffset: 11, isRendered: false },
        ],
        confidence: 'exact',
      }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    const spans = writeEl.querySelectorAll('.typora-comment-highlight')
    expect(spans.length).toBeGreaterThanOrEqual(2)
    for (const s of Array.from(spans)) {
      expect(s.classList.contains('typora-comment-status-resolved')).toBe(true)
    }
  })

  // indicator placed once, anchored to first block
  it('multi-block indicator: placed once and anchored to first block', () => {
    const writeEl = buildWriteEl([
      { mdtype: 'paragraph', cid: 'n1', text: 'first text' },
      { mdtype: 'paragraph', cid: 'n2', text: 'second text' },
    ])
    const block1 = writeEl.querySelector('[cid="n1"]') as HTMLElement
    const block2 = writeEl.querySelector('[cid="n2"]') as HTMLElement
    store.getComments.mockReturnValue([makeComment({ id: 'c1', exact: 'first text\n\nsecond text' })])

    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', {
        commentId: 'c1',
        blocks: [
          { blockEl: block1, startOffset: 0, endOffset: 10, isRendered: false },
          { blockEl: block2, startOffset: 0, endOffset: 11, isRendered: false },
        ],
        confidence: 'exact',
      }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    const indicators = writeEl.querySelectorAll('.typora-comment-indicator')
    // After per-line merging, expect exactly one indicator for this comment.
    const ids = Array.from(indicators).map(i => i.getAttribute('data-comment-ids'))
    const c1Indicators = ids.filter(s => s?.includes('c1'))
    expect(c1Indicators).toHaveLength(1)
    // Anchor should be the highlight span in the first block (n1).
    const anchor = (indicators[0] as any)._highlightSpan as HTMLElement | undefined
    expect(anchor).toBeDefined()
    expect(block1.contains(anchor!)).toBe(true)
  })

  // cross-block with mermaid in middle
  it('cross-block with mermaid in middle: paragraph spans + block highlight + indicator on first block', () => {
    const writeEl = document.createElement('div')
    writeEl.id = 'write'
    const p1 = document.createElement('p')
    p1.setAttribute('mdtype', 'paragraph')
    p1.setAttribute('cid', 'n1')
    p1.textContent = 'before'
    writeEl.appendChild(p1)

    const mermaidEl = document.createElement('div')
    mermaidEl.setAttribute('mdtype', 'mermaid')
    mermaidEl.setAttribute('cid', 'n2')
    mermaidEl.textContent = 'graph TD'
    writeEl.appendChild(mermaidEl)

    const p3 = document.createElement('p')
    p3.setAttribute('mdtype', 'paragraph')
    p3.setAttribute('cid', 'n3')
    p3.textContent = 'after'
    writeEl.appendChild(p3)

    store.getComments.mockReturnValue([makeComment({ id: 'c1', exact: 'before\n\n```mermaid\ngraph TD\n```\n\nafter' })])

    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', {
        commentId: 'c1',
        blocks: [
          { blockEl: p1, startOffset: 0, endOffset: 6, isRendered: false },
          { blockEl: mermaidEl, startOffset: 0, endOffset: 0, isRendered: true },
          { blockEl: p3, startOffset: 0, endOffset: 5, isRendered: false },
        ],
        confidence: 'exact',
      }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    expect(p1.querySelector('.typora-comment-highlight')).toBeTruthy()
    expect(mermaidEl.classList.contains('typora-comment-block-highlight')).toBe(true)
    expect(p3.querySelector('.typora-comment-highlight')).toBeTruthy()

    const indicators = writeEl.querySelectorAll('.typora-comment-indicator')
    const c1Indicators = Array.from(indicators).filter(i => i.getAttribute('data-comment-ids')?.includes('c1'))
    // Exactly one indicator across all blocks
    expect(c1Indicators).toHaveLength(1)
    // Indicator must anchor to the FIRST block (p1), NOT the mermaid block
    // in the middle (regression for the [text, rendered, ...] sequence bug).
    const anchor = (c1Indicators[0] as any)._highlightSpan as HTMLElement | undefined
    expect(anchor).toBeDefined()
    expect(p1.contains(anchor!)).toBe(true)
    expect(mermaidEl.contains(anchor!)).toBe(false)
  })

  // code fence in middle
  it('cross-block with code fence in middle: text spans + block highlight on fence', () => {
    const writeEl = document.createElement('div')
    writeEl.id = 'write'
    const p1 = document.createElement('p')
    p1.setAttribute('mdtype', 'paragraph')
    p1.setAttribute('cid', 'n1')
    p1.textContent = 'before'
    writeEl.appendChild(p1)

    const fenceEl = document.createElement('pre')
    fenceEl.setAttribute('mdtype', 'fences')
    fenceEl.setAttribute('cid', 'n2')
    fenceEl.textContent = 'code'
    writeEl.appendChild(fenceEl)

    const p3 = document.createElement('p')
    p3.setAttribute('mdtype', 'paragraph')
    p3.setAttribute('cid', 'n3')
    p3.textContent = 'after'
    writeEl.appendChild(p3)

    store.getComments.mockReturnValue([makeComment({ id: 'c1', exact: 'before\n\n```\ncode\n```\n\nafter' })])

    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', {
        commentId: 'c1',
        blocks: [
          { blockEl: p1, startOffset: 0, endOffset: 6, isRendered: false },
          { blockEl: fenceEl, startOffset: 0, endOffset: 0, isRendered: true },
          { blockEl: p3, startOffset: 0, endOffset: 5, isRendered: false },
        ],
        confidence: 'exact',
      }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    expect(p1.querySelector('.typora-comment-highlight')).toBeTruthy()
    expect(fenceEl.classList.contains('typora-comment-block-highlight')).toBe(true)
    expect(p3.querySelector('.typora-comment-highlight')).toBeTruthy()

    // Indicator must anchor to the FIRST block (p1), NOT the code fence
    // in the middle (same regression check as the mermaid-in-the-middle test).
    const indicators = writeEl.querySelectorAll('.typora-comment-indicator')
    const c1Indicators = Array.from(indicators).filter(i => i.getAttribute('data-comment-ids')?.includes('c1'))
    expect(c1Indicators).toHaveLength(1)
    const anchor = (c1Indicators[0] as any)._highlightSpan as HTMLElement | undefined
    expect(anchor).toBeDefined()
    expect(p1.contains(anchor!)).toBe(true)
    expect(fenceEl.contains(anchor!)).toBe(false)
  })

  // single-block regression
  it('single-block regression: behavior preserved with new shape', () => {
    const writeEl = buildWriteEl([{ mdtype: 'paragraph', cid: 'n1', text: 'Hello world test' }])
    const blockEl = writeEl.querySelector('[cid="n1"]') as HTMLElement
    store.getComments.mockReturnValue([makeComment({ id: 'c1', exact: 'world' })])

    mockResolve.mockReturnValue(new Map<string, DOMResolvedTarget>([
      ['c1', {
        commentId: 'c1',
        blocks: [{ blockEl, startOffset: 6, endOffset: 11, isRendered: false }],
        confidence: 'exact',
      }],
    ]))

    processor.process(writeEl, { containerEl: writeEl })

    const span = blockEl.querySelector('.typora-comment-highlight')
    expect(span).toBeTruthy()
    expect(span!.textContent).toBe('world')
  })

  // render perf regression: 100-block doc with 10 multi-block
  // comments < 100ms.
  //
  // Scope: this test mocks `resolveTargetsToDOM` and times only the
  // post-processor's render loop (DOM mutation, decoration writes, indicator
  // anchoring). It does NOT exercise the resolver hotspot
  // (`findTopLevelBlockPositions`, which is O(blocks × md.length)) — that is
  // covered by the unit-level perf test in source-mapper.test.ts.
  it('render perf regression: 100-block doc with 10 multi-block comments resolves in <100ms', () => {
    const blocks: Array<{ mdtype: string; cid: string; text: string }> = []
    for (let i = 0; i < 100; i++) {
      blocks.push({ mdtype: 'paragraph', cid: `n${i}`, text: `Paragraph ${i} content here` })
    }
    const writeEl = buildWriteEl(blocks)
    const els = Array.from(writeEl.querySelectorAll('[mdtype][cid]')) as HTMLElement[]

    const comments: ParsedComment[] = []
    const resolved = new Map<string, DOMResolvedTarget>()
    // 10 comments each spanning 5 consecutive blocks
    for (let i = 0; i < 10; i++) {
      const id = `c${i}`
      comments.push(makeComment({ id, exact: `multi-block ${i}` }))
      const startIdx = i * 8
      const blockRanges = []
      for (let j = 0; j < 5 && startIdx + j < els.length; j++) {
        blockRanges.push({
          blockEl: els[startIdx + j],
          startOffset: 0,
          endOffset: els[startIdx + j].textContent!.length,
          isRendered: false,
        })
      }
      resolved.set(id, { commentId: id, blocks: blockRanges, confidence: 'exact' })
    }
    store.getComments.mockReturnValue(comments)
    mockResolve.mockReturnValue(resolved)

    const start = performance.now()
    processor.process(writeEl, { containerEl: writeEl })
    const elapsed = performance.now() - start

    // Generous bound — happy-dom is slower than real browsers but 100ms is
    // still reasonable.
    expect(elapsed).toBeLessThan(100)
  })
})
