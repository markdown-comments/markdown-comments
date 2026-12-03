// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect } from 'vitest'
import { parseComments } from '../../src/comment-parser'
import { addComment, addReply, updateComment } from '../../src/comment-writer'
import { resolveTargets } from '../../src/target-resolver'
import type { CommentData, ReplyData } from '../../src/types'

function makeComment(overrides: Partial<CommentData> = {}): CommentData {
  return {
    id: 'rt-1',
    target: { exact: 'target text' },
    content: 'test content',
    created: { timestamp: '2025-01-01T00:00:00Z' },
    ...overrides,
  }
}

function makeReply(overrides: Partial<ReplyData> = {}): ReplyData {
  return {
    id: 'reply-1',
    content: 'reply content',
    created: { timestamp: '2025-01-01T01:00:00Z' },
    ...overrides,
  }
}

describe('round-trip integration', () => {
  it('addComment → parseComments → verify comment present', () => {
    const md = 'Some target text here.\n'
    const result = addComment(md, makeComment(), md.length)
    const parsed = parseComments(result)
    expect(parsed).toHaveLength(1)
    expect(parsed[0].data.id).toBe('rt-1')
    expect(parsed[0].data.content).toBe('test content')
  })

  it('addComment → addReply → parseComments → verify reply present', () => {
    const md = 'Some target text here.\n'
    let result = addComment(md, makeComment(), md.length)
    result = addReply(result, 'rt-1', makeReply())
    const parsed = parseComments(result)
    expect(parsed).toHaveLength(1)
    expect(parsed[0].data.replies).toHaveLength(1)
    expect(parsed[0].data.replies![0].content).toBe('reply content')
  })

  it('addComment → updateComment → parseComments → verify update persists', () => {
    const md = 'Some target text here.\n'
    let result = addComment(md, makeComment(), md.length)
    result = updateComment(result, 'rt-1', { content: 'updated content', status: 'resolved' })
    const parsed = parseComments(result)
    expect(parsed).toHaveLength(1)
    expect(parsed[0].data.content).toBe('updated content')
    expect(parsed[0].data.status).toBe('resolved')
  })

  it('parseComments → resolveTargets → verify offsets match target.exact text', () => {
    const md = 'Some target text here.\n'
    const result = addComment(md, makeComment(), md.length)
    const parsed = parseComments(result)
    const resolved = resolveTargets(parsed, result)
    const target = resolved.get('rt-1')
    expect(target).toBeDefined()
    expect(result.substring(target!.sourceOffset, target!.sourceOffset + target!.sourceLength))
      .toBe('target text')
  })

  it('comments with "--" in content survive write → parse roundtrip', () => {
    const md = 'Some target text here.\n'
    const result = addComment(md, makeComment({ content: 'has--dashes--here' }), md.length)
    const parsed = parseComments(result)
    expect(parsed).toHaveLength(1)
    expect(parsed[0].data.content).toBe('has--dashes--here')
  })

  it('multiple comments: add 3, parse, verify all 3', () => {
    let md = 'First target text. Second target text. Third target text.\n'
    md = addComment(md, makeComment({ id: 'c1', target: { exact: 'First target text.' } }), md.length)
    md = addComment(md, makeComment({ id: 'c2', target: { exact: 'Second target text.' } }), md.length)
    md = addComment(md, makeComment({ id: 'c3', target: { exact: 'Third target text.' } }), md.length)
    const parsed = parseComments(md)
    expect(parsed).toHaveLength(3)
    expect(parsed.map(c => c.data.id).sort()).toEqual(['c1', 'c2', 'c3'])
  })
})
