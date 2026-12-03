// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CommentStore } from '../../src/comment-store'

import { getFixturesDir } from '../fixtures-path'
const fixturesDir = getFixturesDir()
const read = (name: string) => readFileSync(join(fixturesDir, name), 'utf-8')

const basicMd = read('basic.md')
const lifecycleMd = read('lifecycle.md')
const unanchoredMd = read('unanchored.md')

describe('CommentStore', () => {
  describe('refresh + getComments', () => {
    it('returns empty array before first refresh', () => {
      const store = new CommentStore()
      expect(store.getComments()).toEqual([])
    })

    it('returns parsed comments after refresh', () => {
      const store = new CommentStore()
      store.refresh(basicMd)
      expect(store.getComments()).toHaveLength(7)
    })

    it('updates comments when markdown changes between refreshes', () => {
      const store = new CommentStore()
      store.refresh(basicMd)
      expect(store.getComments()).toHaveLength(7)

      store.refresh('# Empty\n\nNo comments here.')
      expect(store.getComments()).toHaveLength(0)
    })

    it('returns empty array when markdown has no comments', () => {
      const store = new CommentStore()
      store.refresh('# Hello\n\nNo comments.')
      expect(store.getComments()).toEqual([])
    })
  })

  describe('getById', () => {
    it('returns comment with matching id', () => {
      const store = new CommentStore()
      store.refresh(basicMd)
      const c = store.getById('3')
      expect(c).toBeDefined()
      expect(c!.data.id).toBe('3')
    })

    it('returns undefined for non-existent id', () => {
      const store = new CommentStore()
      store.refresh(basicMd)
      expect(store.getById('nonexistent')).toBeUndefined()
    })

    it('returns undefined before first refresh', () => {
      const store = new CommentStore()
      expect(store.getById('1')).toBeUndefined()
    })
  })

  describe('getByStatus', () => {
    it('returns open comments (explicit status)', () => {
      const store = new CommentStore()
      store.refresh(lifecycleMd)
      const open = store.getByStatus('open')
      expect(open.some(c => c.data.id === '1')).toBe(true)
      expect(open.some(c => c.data.id === '6')).toBe(true)
    })

    it('returns open comments (omitted status treated as open)', () => {
      const store = new CommentStore()
      store.refresh(lifecycleMd)
      const open = store.getByStatus('open')
      expect(open.some(c => c.data.id === '2')).toBe(true)
    })

    it('returns resolved comments', () => {
      const store = new CommentStore()
      store.refresh(lifecycleMd)
      const resolved = store.getByStatus('resolved')
      expect(resolved.some(c => c.data.id === '3')).toBe(true)
      expect(resolved.some(c => c.data.id === '7')).toBe(true)
    })

    it('returns archived comments', () => {
      const store = new CommentStore()
      store.refresh(lifecycleMd)
      const archived = store.getByStatus('archived')
      expect(archived.some(c => c.data.id === '4')).toBe(true)
      expect(archived.some(c => c.data.id === '8')).toBe(true)
    })

    it('handles mixed statuses (lifecycle.md fixture)', () => {
      const store = new CommentStore()
      store.refresh(lifecycleMd)
      const open = store.getByStatus('open')
      const resolved = store.getByStatus('resolved')
      const archived = store.getByStatus('archived')
      // open: 1 (explicit), 2 (omitted), 5 (pending→open per RFC §5), 6 (explicit)
      expect(open).toHaveLength(4)
      expect(resolved).toHaveLength(2)
      expect(archived).toHaveLength(2)
    })
  })

  describe('getUnanchored', () => {
    it('returns comments whose target.exact is not in markdown', () => {
      const store = new CommentStore()
      store.refresh(unanchoredMd)
      const unanchored = store.getUnanchored()
      expect(unanchored.some(c => c.data.id === '1')).toBe(true)
      expect(unanchored.some(c => c.data.id === '2')).toBe(true)
    })

    it('returns empty array when all comments are anchored', () => {
      const store = new CommentStore()
      store.refresh(basicMd)
      expect(store.getUnanchored()).toEqual([])
    })

    it('handles mix of anchored and unanchored (unanchored.md fixture)', () => {
      const store = new CommentStore()
      store.refresh(unanchoredMd)
      const unanchored = store.getUnanchored()
      // Unanchored: 1, 2, 4, 5, 7 (target text not in markdown)
      // Anchored: 3 ("the complete phrase" is substring of markdown), 6 (exact match)
      expect(unanchored).toHaveLength(5)
      expect(unanchored.map(c => c.data.id).sort()).toEqual(['1', '2', '4', '5', '7'])
    })

    it('comment with target.exact as substring of markdown text is NOT unanchored', () => {
      const store = new CommentStore()
      store.refresh(unanchoredMd)
      const unanchored = store.getUnanchored()
      // Comment 3 targets "the complete phrase" which IS in the markdown
      expect(unanchored.find(c => c.data.id === '3')).toBeUndefined()
    })
  })

  describe('change events', () => {
    it('emits change on first refresh (empty → comments)', () => {
      const store = new CommentStore()
      const listener = vi.fn()
      store.onChange(listener)
      store.refresh(basicMd)
      expect(listener).toHaveBeenCalledTimes(1)
    })

    it('emits change when comments are added between refreshes', () => {
      const store = new CommentStore()
      store.refresh('# Hello')
      const listener = vi.fn()
      store.onChange(listener)
      store.refresh(basicMd)
      expect(listener).toHaveBeenCalledTimes(1)
    })

    it('emits change when comments are removed between refreshes', () => {
      const store = new CommentStore()
      store.refresh(basicMd)
      const listener = vi.fn()
      store.onChange(listener)
      store.refresh('# Hello')
      expect(listener).toHaveBeenCalledTimes(1)
    })

    it('emits change when comment data changes between refreshes', () => {
      const store = new CommentStore()
      store.refresh(basicMd)
      const listener = vi.fn()
      store.onChange(listener)
      store.refresh(basicMd.replace('"This is a basic comment on the paragraph."', '"Updated comment"'))
      expect(listener).toHaveBeenCalledTimes(1)
    })

    it('does NOT emit change when markdown is identical between refreshes', () => {
      const store = new CommentStore()
      store.refresh(basicMd)
      const listener = vi.fn()
      store.onChange(listener)
      store.refresh(basicMd)
      expect(listener).not.toHaveBeenCalled()
    })

    it('does NOT emit change when non-comment markdown changes but comments are same', () => {
      const md1 = '# Title\n\nParagraph.\n\n<!-- comment {"id":"1","target":{"exact":"Paragraph."},"content":"c","created":{"timestamp":"2025-01-01T00:00:00Z"}} -->\n'
      const md2 = '# New Title\n\nParagraph.\n\n<!-- comment {"id":"1","target":{"exact":"Paragraph."},"content":"c","created":{"timestamp":"2025-01-01T00:00:00Z"}} -->\n'
      const store = new CommentStore()
      store.refresh(md1)
      const listener = vi.fn()
      store.onChange(listener)
      store.refresh(md2)
      expect(listener).not.toHaveBeenCalled()
    })

    it('supports multiple listeners', () => {
      const store = new CommentStore()
      const l1 = vi.fn()
      const l2 = vi.fn()
      store.onChange(l1)
      store.onChange(l2)
      store.refresh(basicMd)
      expect(l1).toHaveBeenCalledTimes(1)
      expect(l2).toHaveBeenCalledTimes(1)
    })

    it('unsubscribe function removes listener', () => {
      const store = new CommentStore()
      const listener = vi.fn()
      const unsub = store.onChange(listener)
      unsub()
      store.refresh(basicMd)
      expect(listener).not.toHaveBeenCalled()
    })

    it('unsubscribed listener does not fire on subsequent changes', () => {
      const store = new CommentStore()
      const listener = vi.fn()
      const unsub = store.onChange(listener)
      store.refresh(basicMd)
      expect(listener).toHaveBeenCalledTimes(1)
      unsub()
      store.refresh('# Empty')
      expect(listener).toHaveBeenCalledTimes(1)
    })
  })
})

describe('CommentStore keeps offsets in step with the cached document', () => {
  const block = [
    '<!-- comment',
    '{"id":"1","target":{"exact":"anchor"},"content":"c","created":{"timestamp":"2024-01-01T00:00:00Z"}}',
    '-->',
  ].join('\n')

  it('re-parses offsets when an edit moves a comment without changing its payload', () => {
    // The store compares a JSON serialization of comment *data* to decide whether
    // anything changed, and that serialization excludes sourceOffset/sourceLength. An
    // edit above the comment therefore leaves the comparison equal while moving the
    // block, so the offsets have to be refreshed regardless of that comparison.
    const before = `# Short\n\nanchor\n\n${block}\n`
    const after = `# A considerably longer heading than the original\n\nanchor\n\n${block}\n`

    const store = new CommentStore()
    store.refresh(before)
    const firstOffset = store.getComments()[0].sourceOffset

    store.refresh(after)
    const moved = store.getComments()[0]

    expect(moved.sourceOffset).not.toBe(firstOffset)
    expect(after.substring(moved.sourceOffset, moved.sourceOffset + moved.sourceLength))
      .toContain('"id":"1"')
  })
})
