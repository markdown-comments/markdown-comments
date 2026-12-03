// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect } from 'vitest'
import { buildTarget } from '../target-builder'
import { addComment, parseComments, resolveTargets, updateComment } from '@markdown-comments/core'
import type { CommentData } from '@markdown-comments/core'
import { findBlockEnd } from '../block-boundary'

describe('roundtrip integration', () => {
  it('basic roundtrip: select → buildTarget → addComment → parse → resolve', () => {
    const text = 'This is a paragraph with some target phrase in it.\n'
    const startOffset = text.indexOf('target phrase')
    const endOffset = startOffset + 'target phrase'.length
    const target = buildTarget(text, startOffset, endOffset)

    const comment: CommentData = {
      id: 'test-1',
      target,
      content: 'test comment',
      created: { timestamp: '2026-01-01T00:00:00Z' },
    }

    const blockEnd = findBlockEnd(text, startOffset)
    const newText = addComment(text, comment, blockEnd)
    const parsed = parseComments(newText)
    const resolved = resolveTargets(parsed, newText)

    expect(resolved.has('test-1')).toBe(true)
    const rt = resolved.get('test-1')!
    expect(newText.substring(rt.sourceOffset, rt.sourceOffset + rt.sourceLength)).toBe(target.exact)
  })

  it('repeated text roundtrip: disambiguates via heading in prefix', () => {
    const text = [
      '# Section A',
      '',
      'The quick brown fox jumps over the lazy dog.',
      '',
      'This is extra padding text to push Section A far away from the selection point.',
      '',
      '# Section B',
      '',
      'The quick brown fox jumps over the lazy dog.',
      '',
    ].join('\n')

    const phrase = 'quick brown fox'
    // Find the SECOND occurrence (in Section B)
    const firstIdx = text.indexOf(phrase)
    const startOffset = text.indexOf(phrase, firstIdx + 1)
    const endOffset = startOffset + phrase.length
    const target = buildTarget(text, startOffset, endOffset)

    expect(target.prefix).toContain('# Section B')

    const comment: CommentData = {
      id: 'test-2',
      target,
      content: 'comment on section B',
      created: { timestamp: '2026-01-01T00:00:00Z' },
    }

    const blockEnd = findBlockEnd(text, startOffset)
    const newText = addComment(text, comment, blockEnd)
    const parsed = parseComments(newText)
    const resolved = resolveTargets(parsed, newText)

    expect(resolved.has('test-2')).toBe(true)
    const rt = resolved.get('test-2')!
    // Should resolve to the Section B occurrence (higher offset)
    expect(rt.sourceOffset).toBeGreaterThan(firstIdx)
    expect(newText.substring(rt.sourceOffset, rt.sourceOffset + rt.sourceLength)).toBe(phrase)
  })

  it('multiple comments roundtrip: two comments resolve correctly', () => {
    const text = 'First phrase appears here. Second phrase appears here.\n'
    const start1 = text.indexOf('First phrase')
    const end1 = start1 + 'First phrase'.length
    const start2 = text.indexOf('Second phrase')
    const end2 = start2 + 'Second phrase'.length

    const target1 = buildTarget(text, start1, end1)
    const target2 = buildTarget(text, start2, end2)

    const comment1: CommentData = {
      id: 'c1',
      target: target1,
      content: 'comment one',
      created: { timestamp: '2026-01-01T00:00:00Z' },
    }
    const comment2: CommentData = {
      id: 'c2',
      target: target2,
      content: 'comment two',
      created: { timestamp: '2026-01-01T00:00:00Z' },
    }

    const blockEnd = findBlockEnd(text, start1)
    let newText = addComment(text, comment1, blockEnd)
    // For the second comment, re-find the block end in the updated text
    const newStart2 = newText.indexOf('Second phrase')
    const blockEnd2 = findBlockEnd(newText, newStart2)
    newText = addComment(newText, comment2, blockEnd2)

    const parsed = parseComments(newText)
    const resolved = resolveTargets(parsed, newText)

    expect(resolved.has('c1')).toBe(true)
    expect(resolved.has('c2')).toBe(true)

    const rt1 = resolved.get('c1')!
    const rt2 = resolved.get('c2')!
    expect(newText.substring(rt1.sourceOffset, rt1.sourceOffset + rt1.sourceLength)).toBe('First phrase')
    expect(newText.substring(rt2.sourceOffset, rt2.sourceOffset + rt2.sourceLength)).toBe('Second phrase')
  })

  it('overlapping comments: two comments targeting overlapping text both resolve', () => {
    const text = 'The quick brown fox jumps over the lazy dog.\n'
    // First comment targets "quick brown fox"
    const start1 = text.indexOf('quick brown fox')
    const end1 = start1 + 'quick brown fox'.length
    // Second comment targets "brown fox jumps" (overlaps with first)
    const start2 = text.indexOf('brown fox jumps')
    const end2 = start2 + 'brown fox jumps'.length

    const target1 = buildTarget(text, start1, end1)
    const target2 = buildTarget(text, start2, end2)

    const comment1: CommentData = {
      id: 'overlap-1',
      target: target1,
      content: 'first overlap',
      created: { timestamp: '2026-01-01T00:00:00Z' },
    }
    const comment2: CommentData = {
      id: 'overlap-2',
      target: target2,
      content: 'second overlap',
      created: { timestamp: '2026-01-01T00:00:00Z' },
    }

    const blockEnd = findBlockEnd(text, start1)
    let newText = addComment(text, comment1, blockEnd)
    const newStart2 = newText.indexOf('brown fox jumps')
    const blockEnd2 = findBlockEnd(newText, newStart2)
    newText = addComment(newText, comment2, blockEnd2)

    const parsed = parseComments(newText)
    const resolved = resolveTargets(parsed, newText)

    expect(resolved.has('overlap-1')).toBe(true)
    expect(resolved.has('overlap-2')).toBe(true)
    expect(newText.substring(resolved.get('overlap-1')!.sourceOffset, resolved.get('overlap-1')!.sourceOffset + resolved.get('overlap-1')!.sourceLength)).toBe('quick brown fox')
    expect(newText.substring(resolved.get('overlap-2')!.sourceOffset, resolved.get('overlap-2')!.sourceOffset + resolved.get('overlap-2')!.sourceLength)).toBe('brown fox jumps')
  })

  it('comment at start of document', () => {
    const text = 'First word in the document.\n'
    const target = buildTarget(text, 0, 'First'.length)
    const comment: CommentData = {
      id: 'start-doc',
      target,
      content: 'at the start',
      created: { timestamp: '2026-01-01T00:00:00Z' },
    }
    const blockEnd = findBlockEnd(text, 0)
    const newText = addComment(text, comment, blockEnd)
    const parsed = parseComments(newText)
    const resolved = resolveTargets(parsed, newText)
    expect(resolved.has('start-doc')).toBe(true)
    expect(newText.substring(resolved.get('start-doc')!.sourceOffset, resolved.get('start-doc')!.sourceOffset + resolved.get('start-doc')!.sourceLength)).toBe('First')
  })

  it('comment at end of document (no trailing newline)', () => {
    const text = 'Some text at the end'
    const start = text.indexOf('end')
    const target = buildTarget(text, start, text.length)
    const comment: CommentData = {
      id: 'end-doc',
      target,
      content: 'at the end',
      created: { timestamp: '2026-01-01T00:00:00Z' },
    }
    const blockEnd = findBlockEnd(text, start)
    const newText = addComment(text, comment, blockEnd)
    const parsed = parseComments(newText)
    const resolved = resolveTargets(parsed, newText)
    expect(resolved.has('end-doc')).toBe(true)
  })

  it('comment adjacent to existing comment block', () => {
    // Start with a document that already has a comment
    const text = 'First phrase and second phrase here.\n\n<!-- comment\n{"id":"existing","target":{"exact":"First phrase"},"content":"old","created":{"timestamp":"2026-01-01T00:00:00Z"}}\n-->\n'
    const start = text.indexOf('second phrase')
    const end = start + 'second phrase'.length
    const target = buildTarget(text, start, end)
    const comment: CommentData = {
      id: 'adjacent',
      target,
      content: 'new comment',
      created: { timestamp: '2026-01-01T00:00:00Z' },
    }
    const blockEnd = findBlockEnd(text, start)
    const newText = addComment(text, comment, blockEnd)
    const parsed = parseComments(newText)
    const resolved = resolveTargets(parsed, newText)
    expect(resolved.has('existing')).toBe(true)
    expect(resolved.has('adjacent')).toBe(true)
    expect(newText.substring(resolved.get('adjacent')!.sourceOffset, resolved.get('adjacent')!.sourceOffset + resolved.get('adjacent')!.sourceLength)).toBe('second phrase')
  })
})

describe('roundtrip integration — additional cases', () => {
  it('updateComment preserves reasoning through roundtrip', () => {
    const text = 'Some target text here.\n'
    const start = text.indexOf('target text')
    const end = start + 'target text'.length
    const target = buildTarget(text, start, end)

    const comment: CommentData = {
      id: 'reason-1',
      target,
      content: 'initial content',
      reasoning: 'initial reasoning',
      created: { timestamp: '2026-01-01T00:00:00Z' },
    }

    const blockEnd = findBlockEnd(text, start)
    let newText = addComment(text, comment, blockEnd)

    // Verify reasoning is in the serialized output
    let parsed = parseComments(newText)
    expect(parsed[0].data.reasoning).toBe('initial reasoning')

    // Update reasoning
    newText = updateComment(newText, 'reason-1', { content: 'updated content', reasoning: 'updated reasoning' })
    parsed = parseComments(newText)
    expect(parsed[0].data.content).toBe('updated content')
    expect(parsed[0].data.reasoning).toBe('updated reasoning')
  })

  it('updateComment can change comment type', () => {
    const text = 'Some target text here.\n'
    const start = text.indexOf('target text')
    const end = start + 'target text'.length
    const target = buildTarget(text, start, end)

    const comment: CommentData = {
      id: 'type-1',
      target,
      content: 'a comment',
      type: 'comment',
      created: { timestamp: '2026-01-01T00:00:00Z' },
    }

    const blockEnd = findBlockEnd(text, start)
    let newText = addComment(text, comment, blockEnd)
    newText = updateComment(newText, 'type-1', { type: 'suggestion' })
    const parsed = parseComments(newText)
    expect(parsed[0].data.type).toBe('suggestion')
  })

  it('cross-block selection: exact truncated, suffix from truncation point', () => {
    const text = 'First TARGET text\n\nSecond block here.\n'
    const start = text.indexOf('TARGET text')
    const end = text.indexOf('Second block here.') + 'Second block here.'.length
    const target = buildTarget(text, start, end)
    // exact should be truncated at \n\n
    expect(target.exact).toBe('TARGET text')
    // suffix should start from after the truncated exact, not from original endOffset
    expect(target.suffix).toContain('\n\nSecond')

    const comment: CommentData = {
      id: 'cross-block',
      target,
      content: 'cross block test',
      created: { timestamp: '2026-01-01T00:00:00Z' },
    }
    const blockEnd = findBlockEnd(text, start)
    const newText = addComment(text, comment, blockEnd)
    const parsed = parseComments(newText)
    const resolved = resolveTargets(parsed, newText)
    expect(resolved.has('cross-block')).toBe(true)
  })

  it('comment near fenced code block', () => {
    const text = 'Text before code.\n\n```js\nconst x = 1;\n```\n\nText TARGET after code.\n'
    const start = text.indexOf('TARGET')
    const end = start + 'TARGET'.length
    const target = buildTarget(text, start, end)
    const comment: CommentData = {
      id: 'near-fence',
      target,
      content: 'near fence',
      created: { timestamp: '2026-01-01T00:00:00Z' },
    }
    const blockEnd = findBlockEnd(text, start)
    const newText = addComment(text, comment, blockEnd)
    const parsed = parseComments(newText)
    const resolved = resolveTargets(parsed, newText)
    expect(resolved.has('near-fence')).toBe(true)
    expect(newText.substring(resolved.get('near-fence')!.sourceOffset, resolved.get('near-fence')!.sourceOffset + resolved.get('near-fence')!.sourceLength)).toBe('TARGET')
  })
})

describe('comment placement with repeated text', () => {
  it('indexOf finds the FIRST occurrence — comment placed after wrong block when user selected the second', () => {
    const text = 'The quick brown fox.\n\nThe quick brown fox.\n'
    const target = 'quick brown fox'
    // User selects the SECOND occurrence
    const firstOccurrence = text.indexOf(target)
    const secondOccurrence = text.indexOf(target, firstOccurrence + 1)
    expect(secondOccurrence).toBeGreaterThan(firstOccurrence)

    // But indexOf(target) always finds the FIRST occurrence
    expect(text.indexOf(target)).toBe(firstOccurrence)

    // This means findBlockEnd computes the wrong insertion point
    const wrongOffset = findBlockEnd(text, firstOccurrence)
    const correctOffset = findBlockEnd(text, secondOccurrence)

    // They should be different — comment should go after second paragraph, not first
    expect(wrongOffset).not.toBe(correctOffset)
  })
})
