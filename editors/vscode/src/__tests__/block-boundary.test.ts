// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect } from 'vitest'
import { findBlockEnd } from '../block-boundary'

describe('findBlockEnd', () => {
  // --- Edge cases ---
  it('empty text returns 0', () => {
    expect(findBlockEnd('', 0)).toBe(0)
  })

  it('offset at end of document returns text.length', () => {
    expect(findBlockEnd('Some text', 9)).toBe(9)
  })

  it('offset beyond text.length returns text.length', () => {
    expect(findBlockEnd('abc', 10)).toBe(3)
  })

  // --- Paragraphs ---
  it('paragraph — returns end before blank line', () => {
    const text = 'Hello world.\n\nNext paragraph.'
    expect(findBlockEnd(text, 5)).toBe(text.indexOf('\n\n'))
  })

  it('paragraph at EOF with no trailing newline', () => {
    const text = 'Just a paragraph'
    expect(findBlockEnd(text, 5)).toBe(text.length)
  })

  it('multi-line paragraph — scans through non-blank lines', () => {
    const text = 'Line one\nLine two\nLine three\n\nNext.'
    expect(findBlockEnd(text, 0)).toBe(text.indexOf('\n\n'))
  })

  it('paragraph containing pipe character — NOT treated as table', () => {
    const text = 'Use flag A | flag B for options.\n\nNext.'
    expect(findBlockEnd(text, 5)).toBe(text.indexOf('\n\n'))
  })

  // --- ATX Headings ---
  it('ATX heading — returns end of heading line', () => {
    const text = '# My Heading\n\nSome text.'
    expect(findBlockEnd(text, 3)).toBe(text.indexOf('\n'))
  })

  // --- Setext Headings ---
  it('setext heading with === — returns end of underline', () => {
    const text = 'My Heading\n==========\n\nSome text.'
    const underlineEnd = text.indexOf('\n', text.indexOf('==='))
    expect(findBlockEnd(text, 3)).toBe(underlineEnd)
  })

  it('setext heading with --- — returns end of underline', () => {
    const text = 'My Heading\n----------\n\nSome text.'
    const underlineEnd = text.indexOf('\n', text.indexOf('---'))
    expect(findBlockEnd(text, 3)).toBe(underlineEnd)
  })

  // --- Fenced Code Blocks ---
  it('fenced code block with backticks — returns end of closing fence', () => {
    const text = '```js\nconst x = 1;\n```\n\nAfter.'
    expect(findBlockEnd(text, 0)).toBe(text.indexOf('\n', text.indexOf('```\n', 4)))
  })

  it('fenced code block with tildes', () => {
    const text = '~~~\ncode\n~~~\n\nAfter.'
    expect(findBlockEnd(text, 0)).toBe(text.indexOf('\n', text.indexOf('~~~\n', 4)))
  })

  it('unclosed fenced code block — returns text.length', () => {
    const text = '```js\nconst x = 1;\nmore code'
    expect(findBlockEnd(text, 0)).toBe(text.length)
  })

  it('offset INSIDE fenced code block (not on opening fence) — returns end of block', () => {
    const text = '```js\nconst x = 1;\n```\n\nAfter.'
    const insideOffset = text.indexOf('const')
    const result = findBlockEnd(text, insideOffset)
    // getFencedCodeRanges returns [start, end) where end is past the closing fence line
    const closingFenceLineEnd = text.indexOf('\n', text.indexOf('```\n', 4))
    expect(result).toBeGreaterThanOrEqual(closingFenceLineEnd)
  })

  it('indented fenced code block (up to 3 spaces)', () => {
    const text = '   ```\n   code\n   ```\n\nAfter.'
    expect(findBlockEnd(text, 0)).toBe(text.indexOf('\n', text.lastIndexOf('```')))
  })

  // --- List Items ---
  it('list item with continuation lines', () => {
    const text = '- Item one\n  continuation\n- Item two'
    const result = findBlockEnd(text, 2)
    expect(text.substring(0, result)).toContain('continuation')
    expect(text.substring(result)).toContain('Item two')
  })

  it('list item followed by another list item', () => {
    const text = '- First\n- Second'
    const result = findBlockEnd(text, 2)
    expect(result).toBeLessThanOrEqual(text.indexOf('\n-'))
  })

  it('list item with blank line + indented continuation', () => {
    const text = '- Item\n\n  continued\n\nNew paragraph.'
    const result = findBlockEnd(text, 2)
    expect(text.substring(0, result + 1)).toContain('continued')
  })

  it('list item with blank line but no continuation', () => {
    const text = '- Item\n\nNew paragraph.'
    const result = findBlockEnd(text, 2)
    expect(result).toBeLessThan(text.indexOf('New'))
  })

  it('ordered list with ) delimiter', () => {
    const text = '1) First item\n2) Second item'
    const result = findBlockEnd(text, 3)
    expect(result).toBeLessThanOrEqual(text.indexOf('\n2'))
  })

  it('ordered list with . delimiter', () => {
    const text = '1. First item\n   continued\n2. Second'
    const result = findBlockEnd(text, 3)
    expect(text.substring(0, result)).toContain('continued')
  })

  // --- Blockquotes ---
  it('blockquote — returns end of last > line', () => {
    const text = '> Line one\n> Line two\n\nParagraph.'
    const result = findBlockEnd(text, 2)
    expect(text.substring(0, result)).toContain('Line two')
    expect(result).toBeLessThan(text.indexOf('Paragraph'))
  })

  it('blockquote with lazy continuation (no > on continuation)', () => {
    const text = '> Start of quote\ncontinuation line\n\nParagraph.'
    const result = findBlockEnd(text, 2)
    expect(text.substring(0, result)).toContain('continuation')
  })

  // --- GFM Tables ---
  it('GFM table — returns end of last row', () => {
    const text = '| A | B |\n|---|---|\n| 1 | 2 |\n\nAfter.'
    const lastRow = text.indexOf('| 1 | 2 |') + '| 1 | 2 |'.length
    expect(findBlockEnd(text, 2)).toBe(lastRow)
  })

  it('line with pipe but no separator row — treated as paragraph', () => {
    const text = 'A | B\nNot a table\n\nNext.'
    expect(findBlockEnd(text, 0)).toBe(text.indexOf('\n\n'))
  })

  // --- HTML Comments ---
  it('HTML comment block — returns end of -->', () => {
    const text = 'Before.\n\n<!-- comment\n{"id":"1"}\n-->\n\nAfter.'
    const commentOffset = text.indexOf('<!--') + 5
    const result = findBlockEnd(text, commentOffset)
    expect(result).toBeGreaterThanOrEqual(text.indexOf('-->') + 3)
  })

  // --- Overlapping/adjacent ---
  it('offset on blank line between blocks — returns end of next block', () => {
    const text = 'First.\n\nSecond.'
    const blankOffset = text.indexOf('\n\n') + 1
    const result = findBlockEnd(text, blankOffset)
    expect(result).toBeGreaterThanOrEqual(text.indexOf('Second'))
  })

  // --- EOF paths ---
  it('setext heading at EOF (no trailing newline)', () => {
    const text = 'Title\n==='
    expect(findBlockEnd(text, 0)).toBe(text.length)
  })

  it('blockquote at EOF', () => {
    const text = '> line one\n> line two'
    expect(findBlockEnd(text, 2)).toBe(text.length)
  })

  it('list item running to EOF', () => {
    const text = '- item\n  continued'
    expect(findBlockEnd(text, 2)).toBe(text.length)
  })

  it('GFM table at EOF', () => {
    const text = '| A |\n|---|\n| 1 |'
    expect(findBlockEnd(text, 0)).toBe(text.length)
  })

  it('HTML comment ending at EOF', () => {
    const text = '<!-- hi -->'
    expect(findBlockEnd(text, 5)).toBe(text.length)
  })

  // --- Nested structures ---
  it('nested blockquote', () => {
    const text = '>> nested\n>> more\n\nAfter'
    const result = findBlockEnd(text, 3)
    expect(result).toBeLessThan(text.indexOf('After'))
    expect(text.substring(0, result)).toContain('more')
  })

  it('nested list', () => {
    const text = '- item\n  - subitem\n\nAfter'
    const result = findBlockEnd(text, 2)
    expect(result).toBeLessThan(text.indexOf('After'))
    expect(text.substring(0, result)).toContain('subitem')
  })
})
