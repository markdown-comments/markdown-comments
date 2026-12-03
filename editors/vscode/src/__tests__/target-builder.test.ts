// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect } from 'vitest'
import { buildTarget, extractContext, MAX_CONTEXT_CHARS } from '../target-builder'

describe('buildTarget', () => {
  it('basic selection — correct exact, prefix, suffix', () => {
    const text = 'Hello world, this is a test document.'
    const start = text.indexOf('this')
    const end = start + 'this'.length
    const target = buildTarget(text, start, end)
    expect(target.exact).toBe('this')
    expect(target.prefix).toContain('Hello world, ')
    expect(target.suffix).toContain(' is a test document.')
  })

  it('word-boundary trimming on prefix — when prefix > 50 chars, trims at first space', () => {
    const longPrefix = 'abcdefghij klmnopqrst uvwxyz abcdefghij klmnopqrst uvwxyz '
    const text = longPrefix + 'TARGET end'
    const start = text.indexOf('TARGET')
    const end = start + 'TARGET'.length
    const target = buildTarget(text, start, end)
    // prefix should be <= 50 chars and not start mid-word
    expect(target.prefix!.length).toBeLessThanOrEqual(50)
    expect(target.prefix![0]).not.toBe(' ')
  })

  it('word-boundary trimming on suffix — when suffix > 50 chars, trims at last space', () => {
    const longSuffix = ' abcdefghij klmnopqrst uvwxyz abcdefghij klmnopqrst uvwxyz'
    const text = 'start TARGET' + longSuffix
    const start = text.indexOf('TARGET')
    const end = start + 'TARGET'.length
    const target = buildTarget(text, start, end)
    expect(target.suffix!.length).toBeLessThanOrEqual(50)
  })

  it('no trimming when under 50 chars — prefix/suffix returned verbatim', () => {
    const text = 'Short prefix TARGET short suffix'
    const start = text.indexOf('TARGET')
    const end = start + 'TARGET'.length
    const target = buildTarget(text, start, end)
    expect(target.prefix).toContain('Short prefix ')
    expect(target.suffix).toContain(' short suffix')
  })

  it('heading-prepend — when prefix < 50 chars and heading exists before selection', () => {
    const text = '# My Heading\n\nSome TARGET text.'
    const start = text.indexOf('TARGET')
    const end = start + 'TARGET'.length
    const target = buildTarget(text, start, end)
    expect(target.prefix).toContain('# My Heading')
  })

  it('heading-prepend with long prefix — when prefix >= 50 chars, no heading prepended', () => {
    const longText = 'a]'.repeat(30)
    const text = '# Heading\n\n' + longText + 'TARGET end'
    const start = text.indexOf('TARGET')
    const end = start + 'TARGET'.length
    const target = buildTarget(text, start, end)
    // With 60 chars of prefix, heading should not be prepended
    // (extractContext already returns 50 chars, so heading-prepend is skipped)
    expect(target.prefix!.length).toBeLessThanOrEqual(50)
  })

  it('no heading before selection — prefix unchanged', () => {
    const text = 'Just a paragraph with TARGET in it.'
    const start = text.indexOf('TARGET')
    const end = start + 'TARGET'.length
    const target = buildTarget(text, start, end)
    expect(target.prefix).toBe('Just a paragraph with ')
  })

  it('cross-block selection — exact truncated at \\n\\n', () => {
    const text = 'First block TARGET\n\nSecond block.'
    const start = text.indexOf('TARGET')
    const end = text.indexOf('Second block.') + 'Second block.'.length
    const target = buildTarget(text, start, end)
    expect(target.exact).toBe('TARGET')
  })

  it('selection at start of document — prefix is empty', () => {
    const text = 'TARGET is at the start.'
    const target = buildTarget(text, 0, 'TARGET'.length)
    expect(target.prefix).toBe('')
  })

  it('selection at end of document — suffix is empty', () => {
    const text = 'Text at the end TARGET'
    const start = text.indexOf('TARGET')
    const end = text.length
    const target = buildTarget(text, start, end)
    expect(target.suffix).toBe('')
  })

  it('inline formatting preserved — exact includes ** or _ markers', () => {
    const text = 'Some **bold TARGET** text.'
    const start = text.indexOf('**bold TARGET**')
    const end = start + '**bold TARGET**'.length
    const target = buildTarget(text, start, end)
    expect(target.exact).toBe('**bold TARGET**')
  })

  it('long word with no spaces — kept as-is (no trimming possible)', () => {
    const longWord = 'a'.repeat(60)
    const text = longWord + 'TARGET rest'
    const start = text.indexOf('TARGET')
    const end = start + 'TARGET'.length
    const target = buildTarget(text, start, end)
    // extractContext can't trim at a space, so it keeps the truncated text
    expect(target.prefix!.length).toBeLessThanOrEqual(50)
  })

  it('multiple headings — nearest heading used', () => {
    const text = '# First\n\nThis is a long paragraph that pushes the first heading far away from the selection.\n\n# Second\n\nSome TARGET text.'
    const start = text.indexOf('TARGET')
    const end = start + 'TARGET'.length
    const target = buildTarget(text, start, end)
    expect(target.prefix).toContain('# Second')
    expect(target.prefix).not.toContain('# First')
  })

  it('heading-prepend validation fails — extra blank lines between heading and selection', () => {
    // heading + '\n\n' + prefix won't match textBefore because there are
    // three newlines between heading and content, not two.
    // The candidate is longer than textBefore so endsWith returns false,
    // and prefix stays as the natural (un-prepended) extractContext result.
    const text = '# H\n\n\nSome TARGET text.'
    const start = text.indexOf('TARGET')
    const end = start + 'TARGET'.length
    const natural = text.substring(0, start) // "# H\n\n\nSome "
    const target = buildTarget(text, start, end)
    // prefix is the natural extractContext result (unchanged by heading-prepend)
    expect(target.prefix).toBe(natural)
  })

  it('heading-prepend adds heading when natural prefix < 50 and candidate matches document', () => {
    // textBefore is 56 chars — natural prefix after word-boundary trimming is 46 chars (< 50)
    // heading-prepend creates candidate that endsWith-matches textBefore, so prefix gets updated
    const text = '# Section B\n\nThis is some text that is moderately long. TARGET here.'
    const start = text.indexOf('TARGET')
    const end = start + 'TARGET'.length
    const target = buildTarget(text, start, end)
    // The candidate should include part of the heading
    expect(target.prefix).toContain('B\n\n')
    expect(target.prefix).toContain('moderately long. ')
    expect(target.prefix!.length).toBeLessThanOrEqual(50)
  })

  it('throws RangeError when startOffset < 0', () => {
    expect(() => buildTarget('hello', -1, 3)).toThrow(RangeError)
  })

  it('throws RangeError when startOffset >= endOffset', () => {
    expect(() => buildTarget('hello', 3, 3)).toThrow(RangeError)
    expect(() => buildTarget('hello', 4, 3)).toThrow(RangeError)
  })

  it('throws RangeError when endOffset > text.length', () => {
    expect(() => buildTarget('hello', 0, 6)).toThrow(RangeError)
  })

  it('cross-block suffix computed from truncated exact, not original endOffset', () => {
    const text = 'First TARGET\n\nSecond block suffix text.'
    const start = text.indexOf('TARGET')
    // Select from TARGET through into second block
    const end = text.length
    const target = buildTarget(text, start, end)
    expect(target.exact).toBe('TARGET')
    // Suffix should start from after the truncated exact (after "TARGET"),
    // which is the "\n\n" boundary — so it picks up "Second block suffix text."
    expect(target.suffix).toContain('Second block suffix text.')
  })

  it('MAX_CONTEXT_CHARS is used as the context limit', () => {
    expect(MAX_CONTEXT_CHARS).toBe(50)
  })
})

describe('extractContext', () => {
  it('returns empty string when from >= to', () => {
    expect(extractContext('hello', 3, 3, 50, 'prefix')).toBe('')
    expect(extractContext('hello', 5, 3, 50, 'suffix')).toBe('')
  })

  it('prefix: no truncation when within maxLen', () => {
    expect(extractContext('hello world', 0, 5, 50, 'prefix')).toBe('hello')
  })

  it('suffix: no truncation when within maxLen', () => {
    expect(extractContext('hello world', 5, 11, 50, 'suffix')).toBe(' world')
  })
})

describe('extractContext — additional edge cases', () => {
  it('suffix: long word with no spaces kept as-is on truncation', () => {
    const longWord = 'a'.repeat(60)
    expect(extractContext('X' + longWord, 1, 61, 50, 'suffix').length).toBe(50)
  })

  it('suffix: trims at last space when truncated', () => {
    // 60 chars of text with spaces
    const text = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet'
    const result = extractContext(text, 0, text.length, 50, 'suffix')
    expect(result.length).toBeLessThanOrEqual(50)
    // Should end at a word boundary (last space within 50 chars)
    expect(result.endsWith(' ')).toBe(false) // trimmed at space means text before space
  })
})

describe('buildTarget — heading-prepend edge cases', () => {
  it('heading-prepend: candidate with no space kept as-is', () => {
    // Create a heading followed by text with no spaces
    const text = '# H\n\n' + 'A'.repeat(55) + 'TARGET rest'
    const start = text.indexOf('TARGET')
    const end = start + 'TARGET'.length
    const target = buildTarget(text, start, end)
    // withHeading = '# H\n\nAAAA...TARGET' prefix portion
    // candidate = last 50 chars of withHeading, which is all A's (no spaces)
    // So spaceIdx === -1, candidate kept as-is
    expect(target.prefix!.length).toBeLessThanOrEqual(50)
  })
})