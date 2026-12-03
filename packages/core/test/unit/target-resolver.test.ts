// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { parseComments } from '../../src/comment-parser'
import { resolveTargets } from '../../src/target-resolver'
import type { ParsedComment } from '../../src/types'
import { getFixturesDir } from '../fixtures-path'

const fixturesDir = getFixturesDir()
const read = (name: string) => readFileSync(join(fixturesDir, name), 'utf-8')

describe('Target Resolver', () => {
  it('resolves single exact match with confidence exact', () => {
    const markdown = read('target-resolution.md')
    const comments = parseComments(markdown)
    const results = resolveTargets(comments, markdown)
    
    const result = results.get('1')
    expect(result).toBeDefined()
    expect(result?.confidence).toBe('exact')
    expect(markdown.substring(result!.sourceOffset, result!.sourceOffset + result!.sourceLength))
      .toBe('unique text that appears nowhere else')
  })

  it('resolves multiple matches disambiguated by prefix', () => {
    const markdown = read('target-resolution.md')
    const comments = parseComments(markdown)
    const results = resolveTargets(comments, markdown)
    
    const result = results.get('2')
    expect(result).toBeDefined()
    expect(result?.confidence).toBe('disambiguated')
    
    const beforeText = markdown.substring(0, result!.sourceOffset)
    expect(beforeText.endsWith('Today I saw ')).toBe(true)
  })

  it('resolves multiple matches disambiguated by suffix', () => {
    const markdown = read('target-resolution.md')
    const comments = parseComments(markdown)
    const results = resolveTargets(comments, markdown)
    
    const result = results.get('3')
    expect(result).toBeDefined()
    expect(result?.confidence).toBe('disambiguated')
    
    const afterText = markdown.substring(result!.sourceOffset + result!.sourceLength)
    expect(afterText.startsWith(' for our analysis')).toBe(true)
  })

  it('resolves multiple matches disambiguated by both prefix and suffix', () => {
    const markdown = read('target-resolution.md')
    const comments = parseComments(markdown)
    const results = resolveTargets(comments, markdown)
    
    const result = results.get('4')
    expect(result).toBeDefined()
    // Only one occurrence of "the system" in fixture, so should be 'exact'
    expect(result?.confidence).toBe('exact')
    
    const beforeText = markdown.substring(0, result!.sourceOffset)
    const afterText = markdown.substring(result!.sourceOffset + result!.sourceLength)
    expect(beforeText.endsWith('restart ')).toBe(true)
    expect(afterText.startsWith(' after applying')).toBe(true)
  })

  it('resolves multiple matches with no disambiguation to first occurrence', () => {
    const markdown = read('target-resolution.md')
    const comments = parseComments(markdown)
    const results = resolveTargets(comments, markdown)
    
    const result = results.get('5')
    expect(result).toBeDefined()
    expect(result?.confidence).toBe('first-occurrence')
    
    const firstOccurrence = markdown.indexOf('common phrase')
    expect(result!.sourceOffset).toBe(firstOccurrence)
  })

  it('omits unanchored comments from result map', () => {
    const markdown = read('target-resolution.md')
    const comments = parseComments(markdown)
    const results = resolveTargets(comments, markdown)
    
    expect(results.has('6')).toBe(false)
  })

  it('excludes target text inside comment blocks from matching', () => {
    const markdown = read('target-resolution.md')
    const comments = parseComments(markdown)
    const results = resolveTargets(comments, markdown)
    
    const result = results.get('5')
    expect(result).toBeDefined()
    
    // Verify it resolves to prose occurrence, not the one inside comment JSON
    const proseOccurrence = markdown.indexOf('Here is a common phrase')
    expect(result!.sourceOffset).toBeGreaterThanOrEqual(proseOccurrence)
  })

  it('includes target text inside fenced code blocks in matching', () => {
    const markdown = read('code-block-targets.md')
    const comments = parseComments(markdown)
    const results = resolveTargets(comments, markdown)
    
    const result = results.get('1')
    expect(result).toBeDefined()
    // Only one occurrence, so should be 'exact'
    expect(result?.confidence).toBe('exact')
    
    const targetText = markdown.substring(result!.sourceOffset, result!.sourceOffset + result!.sourceLength)
    expect(targetText).toBe('print("Hello, world!")')
  })

  it('handles multi-line targets in code blocks', () => {
    const markdown = read('code-block-targets.md')
    const comments = parseComments(markdown)
    const results = resolveTargets(comments, markdown)
    
    const result = results.get('2')
    expect(result).toBeDefined()
    // Only one occurrence, so should be 'exact'
    expect(result?.confidence).toBe('exact')
    
    const targetText = markdown.substring(result!.sourceOffset, result!.sourceOffset + result!.sourceLength)
    expect(targetText).toBe('const result = a + b;\n  console.log(result);')
  })

  it('disambiguates between prose and code block occurrences', () => {
    const markdown = read('code-block-targets.md')
    const comments = parseComments(markdown)
    const results = resolveTargets(comments, markdown)
    
    const result = results.get('3')
    expect(result).toBeDefined()
    expect(result?.confidence).toBe('disambiguated')
    
    const beforeText = markdown.substring(0, result!.sourceOffset)
    expect(beforeText.endsWith('def check():\n    ')).toBe(true)
  })

  it('handles overlapping targets correctly', () => {
    const markdown = read('overlapping.md')
    const comments = parseComments(markdown)
    const results = resolveTargets(comments, markdown)
    
    const result1 = results.get('1')
    const result2 = results.get('2')
    
    expect(result1).toBeDefined()
    expect(result2).toBeDefined()
    expect(result1?.confidence).toBe('exact')
    expect(result2?.confidence).toBe('exact')
    
    // Verify both targets are found despite overlap
    expect(markdown.substring(result1!.sourceOffset, result1!.sourceOffset + result1!.sourceLength))
      .toBe('quick brown fox')
    expect(markdown.substring(result2!.sourceOffset, result2!.sourceOffset + result2!.sourceLength))
      .toBe('brown fox jumps')
  })

  it('handles identical targets from different comments', () => {
    const markdown = read('overlapping.md')
    const comments = parseComments(markdown)
    const results = resolveTargets(comments, markdown)
    
    const result5 = results.get('5')
    const result6 = results.get('6')
    
    expect(result5).toBeDefined()
    expect(result6).toBeDefined()
    expect(result5?.sourceOffset).toBe(result6?.sourceOffset)
    expect(result5?.sourceLength).toBe(result6?.sourceLength)
  })

  it('omits unanchored comments from unanchored fixture', () => {
    const markdown = read('unanchored.md')
    const comments = parseComments(markdown)
    const results = resolveTargets(comments, markdown)
    
    // Only comments 3 and 6 should be anchored
    expect(results.has('1')).toBe(false)
    expect(results.has('2')).toBe(false)
    expect(results.has('3')).toBe(true)
    expect(results.has('4')).toBe(false)
    expect(results.has('5')).toBe(false)
    expect(results.has('6')).toBe(true)
    expect(results.has('7')).toBe(false)
  })

  it('handles long prefix matching', () => {
    const markdown = read('target-resolution.md')
    const comments = parseComments(markdown)
    const results = resolveTargets(comments, markdown)
    
    const result = results.get('7')
    expect(result).toBeDefined()
    // Only one occurrence, so should be 'exact'
    expect(result?.confidence).toBe('exact')
    
    const beforeText = markdown.substring(0, result!.sourceOffset)
    expect(beforeText.endsWith('This is a very long sentence that contains multiple clauses and subclauses, with detailed explanations and examples, leading up to the ')).toBe(true)
  })

  it('resolves targets inside rendered blocks (mermaid/math)', () => {
    const markdown = read('rendered-block-targets.md')
    const comments = parseComments(markdown)
    const results = resolveTargets(comments, markdown)

    // All 5 comments should parse and resolve
    expect(comments.length).toBe(5)
    expect(results.has('1')).toBe(true)
    expect(results.has('2')).toBe(true)
    expect(results.has('3')).toBe(true)
    expect(results.has('4')).toBe(true)
    expect(results.has('5')).toBe(true)
  })

  it('skips comments with empty target.exact', () => {
    const comments: ParsedComment[] = [{
      data: { id: '1', content: 'x', target: { exact: '' }, created: { timestamp: 't' } },
      sourceOffset: 100,
      sourceLength: 50,
    }]
    const results = resolveTargets(comments, 'some markdown text')
    expect(results.size).toBe(0)
  })
})

describe('resolveTargets — repeated-sections.md', () => {
  const markdown = read('repeated-sections.md')
  const comments = parseComments(markdown)
  const results = resolveTargets(comments, markdown)

  it('disambiguates identical text in different sections using prefix', () => {
    const c1 = results.get('c1')
    const c2 = results.get('c2')
    expect(c1).toBeDefined()
    expect(c2).toBeDefined()
    expect(c1!.confidence).toBe('disambiguated')
    expect(c2!.confidence).toBe('disambiguated')
    // They should resolve to different offsets (different sections)
    expect(c1!.sourceOffset).not.toBe(c2!.sourceOffset)
  })

  it('c1 resolves to the first section occurrence', () => {
    const c1 = results.get('c1')!
    const resolved = markdown.substring(c1.sourceOffset, c1.sourceOffset + c1.sourceLength)
    expect(resolved).toBe('The results are significant and noteworthy.')
    // Verify it's in the first section by checking what precedes it
    const before = markdown.substring(0, c1.sourceOffset)
    expect(before).toContain('## First Section')
    expect(before).not.toContain('## Second Section')
  })

  it('c2 resolves to the second section occurrence', () => {
    const c2 = results.get('c2')!
    const resolved = markdown.substring(c2.sourceOffset, c2.sourceOffset + c2.sourceLength)
    expect(resolved).toBe('The results are significant and noteworthy.')
    const before = markdown.substring(0, c2.sourceOffset)
    expect(before).toContain('## Second Section')
  })

  it('c3 (no prefix/suffix) falls back to first-occurrence', () => {
    const c3 = results.get('c3')
    expect(c3).toBeDefined()
    expect(c3!.confidence).toBe('first-occurrence')
  })

  it('c4 (unique text) resolves as exact match', () => {
    const c4 = results.get('c4')
    expect(c4).toBeDefined()
    expect(c4!.confidence).toBe('exact')
    const resolved = markdown.substring(c4!.sourceOffset, c4!.sourceOffset + c4!.sourceLength)
    expect(resolved).toBe('This text only appears once.')
  })
})

describe('resolveTargets — inline-formatting.md', () => {
  const markdown = read('inline-formatting.md')
  const comments = parseComments(markdown)
  const results = resolveTargets(comments, markdown)

  it('resolves all 8 targets with markdown formatting', () => {
    expect(results.size).toBe(8)
  })

  it('resolves bold target to correct text in source', () => {
    const r = results.get('1')!
    expect(markdown.substring(r.sourceOffset, r.sourceOffset + r.sourceLength)).toBe('**bold** text')
  })

  it('resolves inline code target including backticks', () => {
    const r = results.get('3')!
    expect(markdown.substring(r.sourceOffset, r.sourceOffset + r.sourceLength)).toBe('`inline code`')
  })

  it('resolves link target including full markdown syntax', () => {
    const r = results.get('4')!
    expect(markdown.substring(r.sourceOffset, r.sourceOffset + r.sourceLength)).toBe('[link](https://example.com)')
  })

  it('resolves nested formatting target', () => {
    const r = results.get('6')!
    expect(markdown.substring(r.sourceOffset, r.sourceOffset + r.sourceLength)).toBe('**bold and *italic* nested**')
  })
})
