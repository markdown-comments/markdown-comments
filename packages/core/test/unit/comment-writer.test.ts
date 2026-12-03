// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { addComment, updateComment, deleteComment, addReply } from '../../src/comment-writer'
import { parseComments } from '../../src/comment-parser'
import type { CommentData, ReplyData } from '../../src/types'

import { getFixturesDir } from '../fixtures-path'
const fixturesDir = getFixturesDir()
const read = (name: string) => readFileSync(join(fixturesDir, name), 'utf-8')

function makeComment(overrides: Partial<CommentData> = {}): CommentData {
  return {
    id: 'test-1',
    target: { exact: 'test target' },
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

describe('addComment', () => {
  it('inserts comment block at specified offset', () => {
    const md = 'Hello\n\nWorld\n'
    const result = addComment(md, makeComment(), 6)
    expect(result).toContain('<!-- comment')
    expect(result).toContain('-->')
    const parsed = parseComments(result)
    expect(parsed).toHaveLength(1)
    expect(parsed[0].data.id).toBe('test-1')
  })

  it('inserts with blank line separation before the comment block', () => {
    const md = 'Hello\nWorld'
    const result = addComment(md, makeComment(), 5)
    expect(result.substring(5, 7)).toBe('\n\n')
  })

  it('handles insertion at end of file', () => {
    const md = 'Hello\n\n'
    const result = addComment(md, makeComment(), md.length)
    const parsed = parseComments(result)
    expect(parsed).toHaveLength(1)
  })

  it('handles insertion at end of file without trailing newline', () => {
    const md = 'Hello'
    const result = addComment(md, makeComment(), md.length)
    const parsed = parseComments(result)
    expect(parsed).toHaveLength(1)
  })

  it('handles insertion at beginning of file (offset 0)', () => {
    const md = 'Hello'
    const result = addComment(md, makeComment(), 0)
    expect(result.startsWith('<!-- comment')).toBe(true)
    const parsed = parseComments(result)
    expect(parsed).toHaveLength(1)
  })

  it('escapes -- in content field as \\u002d\\u002d', () => {
    const result = addComment('text\n\n', makeComment({ content: 'has--dashes' }), 5)
    expect(result).toContain('\\u002d\\u002d')
    expect(result).not.toMatch(/has--dashes/)
    const parsed = parseComments(result)
    expect(parsed[0].data.content).toBe('has--dashes')
  })

  it('escapes -- in target.exact field as \\u002d\\u002d', () => {
    const result = addComment('text\n\n', makeComment({ target: { exact: 'some--text' } }), 5)
    expect(result).toContain('\\u002d\\u002d')
    const parsed = parseComments(result)
    expect(parsed[0].data.target.exact).toBe('some--text')
  })

  it('escapes -- in author field as \\u002d\\u002d', () => {
    const result = addComment('text\n\n', makeComment({ created: { timestamp: '2025-01-01T00:00:00Z', author: 'user--1' } }), 5)
    expect(result).toContain('\\u002d\\u002d')
    const parsed = parseComments(result)
    expect(parsed[0].data.created.author).toBe('user--1')
  })

  it('escapes -- in reasoning field as \\u002d\\u002d', () => {
    const result = addComment('text\n\n', makeComment({ reasoning: 'because--reasons' }), 5)
    const parsed = parseComments(result)
    expect(parsed[0].data.reasoning).toBe('because--reasons')
  })

  it('produces valid JSON inside the comment block (re-parseable)', () => {
    const result = addComment('text\n\n', makeComment(), 5)
    const parsed = parseComments(result)
    expect(parsed).toHaveLength(1)
    expect(parsed[0].data.id).toBe('test-1')
  })

  it('preserves all CommentData fields in serialized output', () => {
    const full = makeComment({
      type: 'suggestion',
      reasoning: 'because',
      status: 'open',
      created: { timestamp: '2025-01-01T00:00:00Z', author: 'me' },
      target: { exact: 'text', prefix: 'pre', suffix: 'suf' },
      replies: [makeReply()],
    })
    const result = addComment('text\n\n', full, 5)
    const parsed = parseComments(result)
    const d = parsed[0].data
    expect(d.type).toBe('suggestion')
    expect(d.reasoning).toBe('because')
    expect(d.status).toBe('open')
    expect(d.created.author).toBe('me')
    expect(d.target.prefix).toBe('pre')
    expect(d.target.suffix).toBe('suf')
    expect(d.replies).toHaveLength(1)
  })

  it('handles comment with all optional fields populated', () => {
    const full = makeComment({
      type: 'issue',
      reasoning: 'r',
      status: 'resolved',
      replies: [makeReply(), makeReply({ id: 'reply-2' })],
    })
    const result = addComment('text\n\n', full, 5)
    const parsed = parseComments(result)
    expect(parsed[0].data.replies).toHaveLength(2)
  })

  it('handles comment with only required fields', () => {
    const result = addComment('text\n\n', makeComment(), 5)
    const parsed = parseComments(result)
    expect(parsed[0].data.type).toBeUndefined()
  })

  it('handles comment with empty replies array', () => {
    const result = addComment('text\n\n', makeComment({ replies: [] }), 5)
    const parsed = parseComments(result)
    expect(parsed[0].data.replies).toEqual([])
  })

  it('handles comment with existing replies', () => {
    const result = addComment('text\n\n', makeComment({ replies: [makeReply()] }), 5)
    const parsed = parseComments(result)
    expect(parsed[0].data.replies).toHaveLength(1)
  })
})

describe('updateComment', () => {
  const basicMd = read('basic.md')

  it('updates content field of existing comment', () => {
    const result = updateComment(basicMd, '1', { content: 'Updated content' })
    const parsed = parseComments(result)
    expect(parsed.find(c => c.data.id === '1')!.data.content).toBe('Updated content')
  })

  it('updates status field (open → resolved)', () => {
    const result = updateComment(basicMd, '6', { status: 'resolved' })
    const parsed = parseComments(result)
    expect(parsed.find(c => c.data.id === '6')!.data.status).toBe('resolved')
  })

  it('updates type field', () => {
    const result = updateComment(basicMd, '1', { type: 'issue' })
    const parsed = parseComments(result)
    expect(parsed.find(c => c.data.id === '1')!.data.type).toBe('issue')
  })

  it('updates multiple fields at once', () => {
    const result = updateComment(basicMd, '1', { content: 'new', type: 'praise' })
    const parsed = parseComments(result)
    const c = parsed.find(c => c.data.id === '1')!.data
    expect(c.content).toBe('new')
    expect(c.type).toBe('praise')
  })

  it('preserves fields not included in updates', () => {
    const result = updateComment(basicMd, '6', { content: 'new' })
    const parsed = parseComments(result)
    const c = parsed.find(c => c.data.id === '6')!.data
    expect(c.reasoning).toBe('Current implementation doesn\'t handle transient network failures gracefully.')
    expect(c.created.author).toBe('reviewer@example.com')
  })

  it('preserves replies when updating other fields', () => {
    const md = addComment('text\n\n', makeComment({ replies: [makeReply()] }), 5)
    const result = updateComment(md, 'test-1', { content: 'updated' })
    const parsed = parseComments(result)
    expect(parsed[0].data.replies).toHaveLength(1)
  })

  it('preserves sourceOffset position (comment stays in same location)', () => {
    const original = parseComments(basicMd)
    const result = updateComment(basicMd, '3', { content: 'x' })
    const updated = parseComments(result)
    expect(updated[0].sourceOffset).toBe(original[0].sourceOffset)
    expect(updated[1].sourceOffset).toBe(original[1].sourceOffset)
  })

  it('returns markdown unchanged when commentId not found', () => {
    const result = updateComment(basicMd, 'nonexistent', { content: 'x' })
    expect(result).toBe(basicMd)
  })

  it('escapes -- in updated string values', () => {
    const result = updateComment(basicMd, '1', { content: 'has--dashes' })
    expect(result).toContain('\\u002d\\u002d')
    const parsed = parseComments(result)
    expect(parsed.find(c => c.data.id === '1')!.data.content).toBe('has--dashes')
  })

  it('round-trips: parse → update → re-parse produces expected data', () => {
    const result = updateComment(basicMd, '2', { status: 'resolved' })
    const parsed = parseComments(result)
    expect(parsed).toHaveLength(7)
    expect(parsed.find(c => c.data.id === '2')!.data.status).toBe('resolved')
    expect(parsed.find(c => c.data.id === '2')!.data.type).toBe('suggestion')
  })

  it('partial target update preserves existing target fields', () => {
    const result = updateComment(basicMd, '1', { target: { suffix: 'new-suffix' } } as any)
    const parsed = parseComments(result)
    const t = parsed.find(c => c.data.id === '1')!.data.target
    expect(t.exact).toBeTruthy()
    expect(t.suffix).toBe('new-suffix')
  })

  it('partial created update preserves existing timestamp', () => {
    const result = updateComment(basicMd, '1', { created: { author: 'new-author' } } as any)
    const parsed = parseComments(result)
    const c = parsed.find(c => c.data.id === '1')!.data.created
    expect(c.timestamp).toBeTruthy()
    expect(c.author).toBe('new-author')
  })
})

describe('deleteComment', () => {
  const basicMd = read('basic.md')

  it('removes comment block entirely', () => {
    const result = deleteComment(basicMd, '3')
    const parsed = parseComments(result)
    expect(parsed.find(c => c.data.id === '3')).toBeUndefined()
  })

  it('cleans up surrounding blank lines (no triple+ blank lines left)', () => {
    const result = deleteComment(basicMd, '3')
    expect(result).not.toMatch(/\n{3,}/)
  })

  it('returns markdown unchanged when commentId not found', () => {
    const result = deleteComment(basicMd, 'nonexistent')
    expect(result).toBe(basicMd)
  })

  it('handles deleting first comment in file', () => {
    const result = deleteComment(basicMd, '1')
    const parsed = parseComments(result)
    expect(parsed).toHaveLength(6)
    expect(parsed[0].data.id).toBe('2')
  })

  it('handles deleting last comment in file', () => {
    const result = deleteComment(basicMd, '7')
    const parsed = parseComments(result)
    expect(parsed).toHaveLength(6)
    expect(parsed.find(c => c.data.id === '7')).toBeUndefined()
  })

  it('handles deleting only comment in file', () => {
    const md = 'text\n\n<!-- comment {"id":"x","target":{"exact":"t"},"content":"c","created":{"timestamp":"2025-01-01T00:00:00Z"}} -->\n'
    const result = deleteComment(md, 'x')
    expect(parseComments(result)).toHaveLength(0)
  })

  it('handles deleting one of multiple adjacent comments', () => {
    const c1 = '<!-- comment {"id":"a","target":{"exact":"t"},"content":"c","created":{"timestamp":"2025-01-01T00:00:00Z"}} -->'
    const c2 = '<!-- comment {"id":"b","target":{"exact":"t"},"content":"c","created":{"timestamp":"2025-01-01T00:00:00Z"}} -->'
    const md = `text\n\n${c1}\n\n${c2}\n`
    const result = deleteComment(md, 'a')
    const parsed = parseComments(result)
    expect(parsed).toHaveLength(1)
    expect(parsed[0].data.id).toBe('b')
  })

  it('preserves other comments when deleting one', () => {
    const result = deleteComment(basicMd, '4')
    const parsed = parseComments(result)
    expect(parsed).toHaveLength(6)
    expect(parsed.map(c => c.data.id)).not.toContain('4')
    expect(parsed.map(c => c.data.id)).toContain('1')
    expect(parsed.map(c => c.data.id)).toContain('7')
  })

  it('round-trips: parse original → delete → re-parse has one fewer comment', () => {
    const original = parseComments(basicMd)
    const result = deleteComment(basicMd, '5')
    const updated = parseComments(result)
    expect(updated).toHaveLength(original.length - 1)
  })
})

describe('addReply', () => {
  const basicMd = read('basic.md')

  it('appends reply to comment with existing replies', () => {
    const md = addComment('text\n\n', makeComment({ replies: [makeReply()] }), 5)
    const result = addReply(md, 'test-1', makeReply({ id: 'reply-2', content: 'second' }))
    const parsed = parseComments(result)
    expect(parsed[0].data.replies).toHaveLength(2)
    expect(parsed[0].data.replies![1].content).toBe('second')
  })

  it('creates replies array when comment has no replies', () => {
    const result = addReply(basicMd, '1', makeReply())
    const parsed = parseComments(result)
    const c = parsed.find(c => c.data.id === '1')!
    expect(c.data.replies).toHaveLength(1)
    expect(c.data.replies![0].id).toBe('reply-1')
  })

  it('creates replies array when comment has replies: undefined', () => {
    const md = addComment('text\n\n', makeComment(), 5)
    const result = addReply(md, 'test-1', makeReply())
    const parsed = parseComments(result)
    expect(parsed[0].data.replies).toHaveLength(1)
  })

  it('preserves existing replies when adding new one', () => {
    const md = addComment('text\n\n', makeComment({ replies: [makeReply({ id: 'r1' })] }), 5)
    const result = addReply(md, 'test-1', makeReply({ id: 'r2' }))
    const parsed = parseComments(result)
    expect(parsed[0].data.replies).toHaveLength(2)
    expect(parsed[0].data.replies![0].id).toBe('r1')
    expect(parsed[0].data.replies![1].id).toBe('r2')
  })

  it('escapes -- in reply content as \\u002d\\u002d', () => {
    const result = addReply(basicMd, '1', makeReply({ content: 'reply--dash' }))
    expect(result).toContain('\\u002d\\u002d')
    const parsed = parseComments(result)
    expect(parsed.find(c => c.data.id === '1')!.data.replies![0].content).toBe('reply--dash')
  })

  it('escapes -- in reply author as \\u002d\\u002d', () => {
    const result = addReply(basicMd, '1', makeReply({ created: { timestamp: '2025-01-01T00:00:00Z', author: 'user--x' } }))
    const parsed = parseComments(result)
    expect(parsed.find(c => c.data.id === '1')!.data.replies![0].created.author).toBe('user--x')
  })

  it('returns markdown unchanged when commentId not found', () => {
    const result = addReply(basicMd, 'nonexistent', makeReply())
    expect(result).toBe(basicMd)
  })

  it('round-trips: parse → addReply → re-parse shows new reply', () => {
    const result = addReply(basicMd, '7', makeReply({ content: 'new reply' }))
    const parsed = parseComments(result)
    const c = parsed.find(c => c.data.id === '7')!
    expect(c.data.replies).toHaveLength(1)
    expect(c.data.replies![0].content).toBe('new reply')
  })
})

describe('replies.md fixture — pipe-separated reply IDs', () => {
  const repliesMd = read('replies.md')
  const comments = parseComments(repliesMd)

  it('parses 5 comments', () => {
    expect(comments).toHaveLength(5)
  })

  it('comment 2 has one reply with pipe-separated ID', () => {
    const c = comments.find(c => c.data.id === '2')!
    expect(c.data.replies).toHaveLength(1)
    expect(c.data.replies![0].id).toBe('2|r1')
  })

  it('comment 3 has three replies with pipe-separated IDs', () => {
    const c = comments.find(c => c.data.id === '3')!
    expect(c.data.replies).toHaveLength(3)
    expect(c.data.replies![0].id).toBe('3|r1')
    expect(c.data.replies![1].id).toBe('3|r2')
    expect(c.data.replies![2].id).toBe('3|r3')
  })

  it('addReply to replies.md produces pipe-separated ID', () => {
    const result = addReply(repliesMd, '1', makeReply({ id: '1|r1', content: 'new reply' }))
    const parsed = parseComments(result)
    const c = parsed.find(c => c.data.id === '1')!
    expect(c.data.replies).toHaveLength(1)
    expect(c.data.replies![0].id).toBe('1|r1')
  })
})

describe('comment-writer — round-trip with escaping.md', () => {
  const escapingMd = read('escaping.md')

  it('parse → update comment 1 content with new -- text → re-parse → content has --', () => {
    const result = updateComment(escapingMd, '1', { content: 'new--content--here' })
    const parsed = parseComments(result)
    expect(parsed.find(c => c.data.id === '1')!.data.content).toBe('new--content--here')
  })

  it('parse → delete comment 4 → re-parse → 7 comments remain', () => {
    const result = deleteComment(escapingMd, '4')
    const parsed = parseComments(result)
    expect(parsed).toHaveLength(7)
    expect(parsed.find(c => c.data.id === '4')).toBeUndefined()
  })

  it('parse → add reply with -- to comment 7 → re-parse → reply has --', () => {
    const result = addReply(escapingMd, '7', makeReply({ content: 'reply--with--dashes' }))
    const parsed = parseComments(result)
    const c = parsed.find(c => c.data.id === '7')!
    expect(c.data.replies![0].content).toBe('reply--with--dashes')
  })
})

describe('comment-writer — round-trip with basic.md', () => {
  const basicMd = read('basic.md')

  it('parse → update comment 2 status to resolved → re-parse → status is resolved', () => {
    const result = updateComment(basicMd, '2', { status: 'resolved' })
    const parsed = parseComments(result)
    expect(parsed.find(c => c.data.id === '2')!.data.status).toBe('resolved')
  })

  it('parse → delete comment 3 → re-parse → 6 comments, no id "3"', () => {
    const result = deleteComment(basicMd, '3')
    const parsed = parseComments(result)
    expect(parsed).toHaveLength(6)
    expect(parsed.find(c => c.data.id === '3')).toBeUndefined()
  })

  it('parse → add new comment after first paragraph → re-parse → 8 comments', () => {
    const firstParagraphEnd = basicMd.indexOf('\n\n<!-- comment')
    const result = addComment(basicMd, makeComment({ id: 'new-1' }), firstParagraphEnd)
    const parsed = parseComments(result)
    expect(parsed).toHaveLength(8)
    expect(parsed.find(c => c.data.id === 'new-1')).toBeDefined()
  })
})

describe('deleteComment blank-line cleanup is scoped to the deletion', () => {
  const block = [
    '<!-- comment',
    '{"id":"1","target":{"exact":"Target paragraph"},"content":"c","created":{"timestamp":"2024-01-01T00:00:00Z"}}',
    '-->',
  ].join('\n')

  it('leaves blank lines inside a fenced code block untouched', () => {
    // Blank lines inside a fence are legitimate content, and this package treats fenced
    // regions as opaque elsewhere. A document-wide collapse would silently rewrite them,
    // so deleting a comment must not alter anything but the join it created.
    const fenced = '```python\nx = 1\n\n\n\ny = 2\n```'
    const md = `# Title\n\nTarget paragraph here.\n\n${block}\n\n${fenced}\n`

    const result = deleteComment(md, '1')

    expect(result).toContain(fenced)
    expect(parseComments(result)).toHaveLength(0)
  })

  it('still collapses the blank lines left behind at the deletion point', () => {
    const md = `# Title\n\nTarget paragraph here.\n\n${block}\n\nTrailing paragraph.\n`
    const result = deleteComment(md, '1')

    expect(result).not.toMatch(/\n{3,}/)
    expect(result).toContain('Target paragraph here.')
    expect(result).toContain('Trailing paragraph.')
  })
})
