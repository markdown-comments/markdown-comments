// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect } from 'vitest'
import {
  resolveEditor,
  isSameDocument,
  computeMinimalDiff,
  mapCommentsForWebview,
  commentBlocksOverlapRange,
  countByStatus,
} from '../extension-utils'
import type { ParsedComment, ResolvedTarget } from '@markdown-comments/core'
import { parsedFromPayload } from './crafted-comment'

describe('resolveEditor', () => {
  const mkEditor = (lang: string) => ({ document: { languageId: lang } })

  it('returns activeEditor when it is markdown', () => {
    const active = mkEditor('markdown')
    const last = mkEditor('markdown')
    expect(resolveEditor(active, last)).toBe(active)
  })

  it('returns lastMarkdownEditor when activeEditor is non-markdown', () => {
    const active = mkEditor('json')
    const last = mkEditor('markdown')
    expect(resolveEditor(active, last)).toBe(last)
  })

  it('returns undefined when both are undefined', () => {
    expect(resolveEditor(undefined, undefined)).toBeUndefined()
  })
})

describe('isSameDocument', () => {
  it('matches two URI objects that name the same file', () => {
    expect(isSameDocument(new URL('file:///ws/notes/a.md'), new URL('file:///ws/notes/a.md'))).toBe(true)
  })

  it('does not match a different file', () => {
    expect(isSameDocument(new URL('file:///ws/notes/a.md'), new URL('file:///ws/notes/b.md'))).toBe(false)
  })

  it('does not match a file with the same name in another folder', () => {
    expect(isSameDocument(new URL('file:///ws/one/README.md'), new URL('file:///ws/two/README.md'))).toBe(false)
  })

  it('does not match the same path under another scheme', () => {
    expect(isSameDocument(new URL('file:///ws/notes/a.md'), new URL('untitled:/ws/notes/a.md'))).toBe(false)
  })
})

describe('computeMinimalDiff', () => {
  it('returns empty diff for identical texts', () => {
    const text = 'hello world'
    const { start, oldEnd, newEnd } = computeMinimalDiff(text, text)
    expect(start).toBe(text.length)
    expect(oldEnd).toBe(text.length)
    expect(newEnd).toBe(text.length)
  })

  it('detects text appended at end', () => {
    const { start, oldEnd, newEnd } = computeMinimalDiff('abc', 'abcdef')
    expect(start).toBe(3)
    expect(oldEnd).toBe(3)
    expect(newEnd).toBe(6)
  })

  it('detects in-place replacement', () => {
    const { start, oldEnd, newEnd } = computeMinimalDiff('abcXYZdef', 'abcABCdef')
    expect(start).toBe(3)
    expect(oldEnd).toBe(6)
    expect(newEnd).toBe(6)
  })

  it('detects deletion from middle', () => {
    const { start, oldEnd, newEnd } = computeMinimalDiff('abcXYZdef', 'abcdef')
    expect(start).toBe(3)
    expect(oldEnd).toBe(6)
    expect(newEnd).toBe(3)
  })
})

describe('mapCommentsForWebview', () => {
  const makeComment = (id: string): ParsedComment => ({
    data: {
      id,
      type: 'comment',
      content: `content-${id}`,
      status: 'open',
      created: { timestamp: '2024-01-01T00:00:00Z' },
      replies: [],
      target: { exact: 'some text' },
    },
    sourceOffset: 0,
    sourceLength: 100,
  })

  it('maps fields correctly with anchored=true when in resolved map', () => {
    const c = makeComment('c1')
    const resolved = new Map<string, ResolvedTarget>([
      ['c1', { commentId: 'c1', sourceOffset: 0, sourceLength: 10, confidence: 'exact' }],
    ])
    const result = mapCommentsForWebview([c], resolved)
    expect(result.comments).toHaveLength(1)
    expect(result.comments[0].id).toBe('c1')
    expect(result.comments[0].anchored).toBe(true)
    expect(result.comments[0].content).toBe('content-c1')
    expect(result.pendingTargetText).toBeUndefined()
  })

  it('sets anchored=false when NOT in resolved map and includes pendingTargetText', () => {
    const c = makeComment('c2')
    const resolved = new Map<string, ResolvedTarget>()
    const result = mapCommentsForWebview([c], resolved, 'pending text')
    expect(result.comments[0].anchored).toBe(false)
    expect(result.pendingTargetText).toBe('pending text')
  })
})

describe('countByStatus', () => {
  const withStatus = (status: unknown): ParsedComment => parsedFromPayload(status === undefined ? {} : { status }).comments[0]

  it('counts listed statuses and leaves archived out of both counts', () => {
    const comments = [withStatus('open'), withStatus('resolved'), withStatus('resolved'), withStatus('archived')]
    expect(countByStatus(comments)).toEqual({ open: 1, resolved: 2 })
  })

  it('counts a missing or unrecognized status as open', () => {
    const comments = [withStatus(undefined), withStatus('nonsense'), withStatus('a b')]
    expect(countByStatus(comments)).toEqual({ open: 3, resolved: 0 })
  })
})

describe('commentBlocksOverlapRange', () => {
  const blocks = [
    { sourceOffset: 1000, sourceLength: 200 },
    { sourceOffset: 2000, sourceLength: 150 },
  ]

  it('returns false when change is far outside all blocks', () => {
    expect(commentBlocksOverlapRange(blocks, 0, 50)).toBe(false)
  })

  it('returns true when change is inside a block', () => {
    expect(commentBlocksOverlapRange(blocks, 1050, 1100)).toBe(true)
  })

  it('returns true when change is adjacent within 200 chars', () => {
    // block ends at 1200, change starts at 1350 → within 200 of blockEnd
    expect(commentBlocksOverlapRange(blocks, 1350, 1380)).toBe(true)
  })

  it('returns false when change is beyond 200-char margin', () => {
    // block ends at 1200, change starts at 1500 → 300 past blockEnd+200=1400
    expect(commentBlocksOverlapRange(blocks, 1500, 1600)).toBe(false)
  })

  it('returns false for empty comments array', () => {
    expect(commentBlocksOverlapRange([], 100, 200)).toBe(false)
  })
})
