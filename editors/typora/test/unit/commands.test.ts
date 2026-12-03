// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('../../src/source-mapper', () => ({
  mapSelectionToSource: vi.fn(),
}))

import { addCommentCommand, toggleVisibilityCommand, nextCommentCommand, prevCommentCommand, openSidebarCommand } from '../../src/commands'
import { mapSelectionToSource } from '../../src/source-mapper'

const mockMapSelection = vi.mocked(mapSelectionToSource)

function mockPopover() {
  return { showCreate: vi.fn(), showView: vi.fn(), showStacked: vi.fn(), hide: vi.fn(), isVisible: false, destroy: vi.fn() }
}

function mockStore(comments: any[] = []) {
  return { getComments: vi.fn(() => comments), getById: vi.fn(), refresh: vi.fn(), onChange: vi.fn() }
}

function mockSettings(overrides: Record<string, any> = {}) {
  const data: Record<string, any> = { showResolved: true, showArchived: false, ...overrides }
  return { get: vi.fn((key: string) => data[key]), set: vi.fn(), onChange: vi.fn() }
}

function makeComment(id: string, offset: number, status?: string) {
  return {
    data: { id, type: 'comment' as const, target: { exact: 'text' }, content: 'c', created: { timestamp: '2025-01-01T00:00:00Z' }, status },
    sourceOffset: offset,
    sourceLength: 50,
  }
}

describe('commands', () => {
  let writingArea: HTMLElement

  beforeEach(() => {
    vi.clearAllMocks()
    mockMapSelection.mockReset()
    writingArea = document.createElement('div')
    writingArea.id = 'write'
    document.body.innerHTML = ''
    document.body.appendChild(writingArea)
  })

  describe('addCommentCommand', () => {
    it('returns command with correct id and hotkey', () => {
      const cmd = addCommentCommand(mockPopover() as any, writingArea)
      expect(cmd.id).toBe('add')
      expect(cmd.hotkey).toBe('Cmd+Shift+C')
    })

    it('no-ops when selection is collapsed', () => {
      const popover = mockPopover()
      const cmd = addCommentCommand(popover as any, writingArea)
      // Default selection is collapsed
      cmd.callback()
      expect(popover.showCreate).not.toHaveBeenCalled()
    })

    it('no-ops when mapSelectionToSource returns null', () => {
      const popover = mockPopover()
      mockMapSelection.mockReturnValue(null)
      const cmd = addCommentCommand(popover as any, writingArea)

      // Create a non-collapsed selection
      const textNode = document.createTextNode('Hello world')
      writingArea.appendChild(textNode)
      const range = document.createRange()
      range.setStart(textNode, 0)
      range.setEnd(textNode, 5)
      window.getSelection()?.removeAllRanges()
      window.getSelection()?.addRange(range)

      cmd.callback()
      expect(popover.showCreate).not.toHaveBeenCalled()
    })

    it('calls showCreate when selection is valid', () => {
      const popover = mockPopover()
      const mapping = { targetExact: 'Hello', prefix: '', suffix: ' world' }
      mockMapSelection.mockReturnValue(mapping)
      const cmd = addCommentCommand(popover as any, writingArea)

      const textNode = document.createTextNode('Hello world')
      writingArea.appendChild(textNode)
      const range = document.createRange()
      range.setStart(textNode, 0)
      range.setEnd(textNode, 5)
      window.getSelection()?.removeAllRanges()
      window.getSelection()?.addRange(range)

      cmd.callback()
      expect(popover.showCreate).toHaveBeenCalledOnce()
      expect(popover.showCreate).toHaveBeenCalledWith(
        expect.any(DOMRect),
        'Hello',
        mapping
      )
    })
  })

  describe('toggleVisibilityCommand', () => {
    it('returns command with correct id and hotkey', () => {
      const cmd = toggleVisibilityCommand(writingArea)
      expect(cmd.id).toBe('toggle-visibility')
      expect(cmd.hotkey).toBe('')
    })

    it('toggles typora-comments-hidden class', () => {
      const cmd = toggleVisibilityCommand(writingArea)
      cmd.callback()
      expect(writingArea.classList.contains('typora-comments-hidden')).toBe(true)
      cmd.callback()
      expect(writingArea.classList.contains('typora-comments-hidden')).toBe(false)
    })
  })

  describe('nextCommentCommand', () => {
    it('returns command with correct id and hotkey', () => {
      const cmd = nextCommentCommand(mockStore() as any, mockPopover() as any, mockSettings())
      expect(cmd.id).toBe('next')
      expect(cmd.hotkey).toBe('')
    })

    it('no-ops when no comments exist', () => {
      const popover = mockPopover()
      const cmd = nextCommentCommand(mockStore([]) as any, popover as any, mockSettings())
      cmd.callback()
      expect(popover.showView).not.toHaveBeenCalled()
    })

    it('no-ops when all comments are filtered out', () => {
      const popover = mockPopover()
      const comments = [makeComment('c1', 0, 'resolved')]
      const cmd = nextCommentCommand(mockStore(comments) as any, popover as any, mockSettings({ showResolved: false }))
      cmd.callback()
      expect(popover.showView).not.toHaveBeenCalled()
    })

    it('navigates to next comment', () => {
      const popover = mockPopover()
      const comments = [makeComment('c1', 0), makeComment('c2', 100), makeComment('c3', 200)]

      // Add highlight elements to DOM
      for (const c of comments) {
        const span = document.createElement('span')
        span.className = 'typora-comment-highlight'
        span.setAttribute('data-comment-ids', c.data.id)
        writingArea.appendChild(span)
      }

      const cmd = nextCommentCommand(mockStore(comments) as any, popover as any, mockSettings())
      cmd.callback()
      expect(popover.showView).toHaveBeenCalledOnce()
    })

    it('wraps around at end', () => {
      const popover = mockPopover()
      const comments = [makeComment('c1', 0)]

      const span = document.createElement('span')
      span.className = 'typora-comment-highlight'
      span.setAttribute('data-comment-ids', 'c1')
      writingArea.appendChild(span)

      const cmd = nextCommentCommand(mockStore(comments) as any, popover as any, mockSettings())
      cmd.callback()
      // With only 1 comment, next wraps to same comment
      expect(popover.showView).toHaveBeenCalledOnce()
    })

    it('skips unanchored comments (no highlight element)', () => {
      const popover = mockPopover()
      const comments = [makeComment('c1', 0), makeComment('c2', 100)]

      // Only add highlight for c2, not c1
      const span = document.createElement('span')
      span.className = 'typora-comment-highlight'
      span.setAttribute('data-comment-ids', 'c2')
      writingArea.appendChild(span)

      const cmd = nextCommentCommand(mockStore(comments) as any, popover as any, mockSettings())
      cmd.callback()
      expect(popover.showView).toHaveBeenCalledOnce()
      // Should navigate to c2 (the only anchored one)
      const callArgs = popover.showView.mock.calls[0]
      expect(callArgs[1].id).toBe('c2')
    })
  })

  describe('prevCommentCommand', () => {
    it('returns command with correct id and hotkey', () => {
      const cmd = prevCommentCommand(mockStore() as any, mockPopover() as any, mockSettings())
      expect(cmd.id).toBe('prev')
      expect(cmd.hotkey).toBe('')
    })

    it('navigates to previous comment', () => {
      const popover = mockPopover()
      const comments = [makeComment('c1', 0), makeComment('c2', 100)]

      for (const c of comments) {
        const span = document.createElement('span')
        span.className = 'typora-comment-highlight'
        span.setAttribute('data-comment-ids', c.data.id)
        writingArea.appendChild(span)
      }

      const cmd = prevCommentCommand(mockStore(comments) as any, popover as any, mockSettings())
      cmd.callback()
      expect(popover.showView).toHaveBeenCalledOnce()
    })
  })

  describe('openSidebarCommand', () => {
    it('returns command with correct id and hotkey', () => {
      const cmd = openSidebarCommand()
      expect(cmd.id).toBe('open-sidebar')
      expect(cmd.hotkey).toBe('')
    })

    it('callback is a no-op', () => {
      const cmd = openSidebarCommand()
      expect(() => cmd.callback()).not.toThrow()
    })
  })
})

describe('Gutter add-comment button', () => {
  it('saves and restores selection across range clone', () => {
    const el = document.createElement('div')
    el.textContent = 'Hello world test text'
    document.body.appendChild(el)

    const textNode = el.firstChild!
    const range = document.createRange()
    range.setStart(textNode, 6)
    range.setEnd(textNode, 11)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)

    expect(sel.toString()).toBe('world')

    // Clone and save (like the gutter button does)
    const savedRange = sel.getRangeAt(0).cloneRange()
    const savedText = sel.toString()

    // Clear selection (simulates clicking the button)
    sel.removeAllRanges()
    expect(sel.isCollapsed).toBe(true)

    // Restore from saved range
    sel.addRange(savedRange)
    expect(sel.toString()).toBe('world')
    expect(savedText).toBe('world')

    document.body.removeChild(el)
  })

  it('cloned range survives original selection change', () => {
    const el = document.createElement('div')
    el.textContent = 'Hello world test text'
    document.body.appendChild(el)

    const textNode = el.firstChild!
    const range = document.createRange()
    range.setStart(textNode, 6)
    range.setEnd(textNode, 11)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)

    const savedRange = sel.getRangeAt(0).cloneRange()

    // Change selection to something else
    const range2 = document.createRange()
    range2.setStart(textNode, 0)
    range2.setEnd(textNode, 5)
    sel.removeAllRanges()
    sel.addRange(range2)
    expect(sel.toString()).toBe('Hello')

    // Saved range still points to original selection
    expect(savedRange.toString()).toBe('world')

    document.body.removeChild(el)
  })
})

describe('Cross-block selection truncation', () => {
  it('truncates text containing double newline to first block', () => {
    const text = 'Another Section\n\nThe quick brown fox'
    const truncated = text.includes('\n\n') ? text.split('\n\n')[0] : text
    expect(truncated).toBe('Another Section')
  })

  it('preserves single-block text unchanged', () => {
    const text = 'The quick brown fox jumps over the lazy dog'
    const truncated = text.includes('\n\n') ? text.split('\n\n')[0] : text
    expect(truncated).toBe('The quick brown fox jumps over the lazy dog')
  })

  it('handles text with single newline (not cross-block)', () => {
    const text = 'line one\nline two'
    const truncated = text.includes('\n\n') ? text.split('\n\n')[0] : text
    expect(truncated).toBe('line one\nline two')
  })
})

describe('Prefix/suffix extraction from markdown', () => {
  it('extracts prefix and suffix around target in markdown', () => {
    const md = '## Introduction\n\nThe quick brown fox jumps over the lazy dog.'
    const target = 'brown fox'
    const idx = md.indexOf(target)
    expect(idx).toBeGreaterThan(-1)
    const prefix = md.slice(Math.max(0, idx - 50), idx)
    const suffix = md.slice(idx + target.length, idx + target.length + 50)
    expect(prefix).toContain('The quick ')
    expect(suffix).toContain(' jumps over')
  })

  it('skips comment blocks when searching for target', () => {
    const md = 'Hello world.\n\n<!-- comment\n{"id":"x","target":{"exact":"Hello world."},"content":"c","created":{"timestamp":"t","author":"a"}}\n-->\n\nHello world.'
    const target = 'Hello world.'
    const commentBlockRe = /<!-- comment\n[\s\S]*?\n-->/g
    const ranges: Array<[number, number]> = []
    let m: RegExpExecArray | null
    while ((m = commentBlockRe.exec(md)) !== null) ranges.push([m.index, m.index + m[0].length])

    // Find first occurrence outside comment blocks
    let idx = -1
    let searchFrom = 0
    while ((searchFrom = md.indexOf(target, searchFrom)) !== -1) {
      if (!ranges.some(([s, e]) => searchFrom >= s && searchFrom < e)) {
        idx = searchFrom
        break
      }
      searchFrom++
    }
    expect(idx).toBe(0) // First occurrence is at start, outside comment blocks
  })

  it('finds second occurrence when first is inside comment block', () => {
    const md = '<!-- comment\n{"id":"x","target":{"exact":"test text"},"content":"c","created":{"timestamp":"t","author":"a"}}\n-->\n\ntest text here.'
    const target = 'test text'
    const commentBlockRe = /<!-- comment\n[\s\S]*?\n-->/g
    const ranges: Array<[number, number]> = []
    let m: RegExpExecArray | null
    while ((m = commentBlockRe.exec(md)) !== null) ranges.push([m.index, m.index + m[0].length])

    let idx = -1
    let searchFrom = 0
    while ((searchFrom = md.indexOf(target, searchFrom)) !== -1) {
      if (!ranges.some(([s, e]) => searchFrom >= s && searchFrom < e)) {
        idx = searchFrom
        break
      }
      searchFrom++
    }
    // Should find the one in the content, not inside the comment block
    expect(idx).toBeGreaterThan(ranges[0][1])
    expect(md.slice(idx, idx + target.length)).toBe('test text')
  })
})

describe('Heading-based prefix disambiguation', () => {
  it('preceding heading disambiguates identical paragraphs in different sections', () => {
    const md = '## Section A\n\nThe quick brown fox.\n\n## Section B\n\nThe quick brown fox.'
    const target = 'The quick brown fox.'

    // Simulate: block prefix is empty (target at start of block)
    // Prepend heading: "## Section B\n\n"
    const headingMd = '## Section B'
    const blockPrefix = ''
    const prefix = (headingMd + '\n\n' + blockPrefix).slice(-50)

    // resolveTargets checks: markdown.substring(0, matchIndex).endsWith(prefix)
    const firstIdx = md.indexOf(target) // in Section A
    const secondIdx = md.indexOf(target, firstIdx + 1) // in Section B

    const beforeFirst = md.substring(0, firstIdx)
    const beforeSecond = md.substring(0, secondIdx)

    expect(beforeFirst.endsWith(prefix)).toBe(false) // Section A doesn't match
    expect(beforeSecond.endsWith(prefix)).toBe(true)  // Section B matches
  })
})
