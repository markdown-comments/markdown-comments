// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { parseComments } from '@markdown-comments/core'
import { resolveTargets } from '@markdown-comments/core'
import { addComment } from '@markdown-comments/core'
import { getFixturesDir } from '../fixtures-path'

const fixturesDir = getFixturesDir()
const read = (name: string) => readFileSync(join(fixturesDir, name), 'utf-8')

describe('Repeated Text Disambiguation', () => {
  it('parseComments finds all 4 comments', () => {
    const markdown = read('repeated-sections.md')
    const comments = parseComments(markdown)
    expect(comments.length).toBe(4)
  })

  it('resolveTargets disambiguates c1 to first section via prefix', () => {
    const markdown = read('repeated-sections.md')
    const comments = parseComments(markdown)
    const results = resolveTargets(comments, markdown)
    
    const result = results.get('c1')
    expect(result).toBeDefined()
    expect(markdown.substring(0, result!.sourceOffset).endsWith('## First Section\n\n')).toBe(true)
  })

  it('resolveTargets disambiguates c2 to second section via prefix', () => {
    const markdown = read('repeated-sections.md')
    const comments = parseComments(markdown)
    const results = resolveTargets(comments, markdown)
    
    const result1 = results.get('c1')
    const result2 = results.get('c2')
    expect(result2).toBeDefined()
    expect(markdown.substring(0, result2!.sourceOffset).endsWith('## Second Section\n\n')).toBe(true)
    expect(result1!.sourceOffset).not.toBe(result2!.sourceOffset)
  })

  it('c3 with no prefix falls back to first occurrence', () => {
    const markdown = read('repeated-sections.md')
    const comments = parseComments(markdown)
    const results = resolveTargets(comments, markdown)
    
    const result1 = results.get('c1')
    const result3 = results.get('c3')
    expect(result3).toBeDefined()
    expect(result3!.confidence).toBe('first-occurrence')
    expect(result3!.sourceOffset).toBe(result1!.sourceOffset)
  })

  it('round-trip: addComment then parse and resolve returns same location', () => {
    const baseMarkdown = `## First Section

The results are significant and noteworthy.

## Second Section

The results are significant and noteworthy.

## Unique Section

This text only appears once.`
    
    const withComment = addComment(baseMarkdown, {
      id: 'test',
      target: { exact: 'The results are significant and noteworthy.', prefix: '## Second Section\n\n' },
      content: 'Test comment',
      created: { timestamp: '2024-01-01T00:00:00Z', author: 'test' }
    })
    
    const comments = parseComments(withComment)
    const results = resolveTargets(comments, withComment)
    const result = results.get('test')
    
    expect(result).toBeDefined()
    expect(withComment.substring(0, result!.sourceOffset).endsWith('## Second Section\n\n')).toBe(true)
  })
})