// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { CommentData, ParsedComment } from '../../src/types'
import type { SourceMapping } from '../../src/source-mapper'

vi.mock('@markdown-comments/core', async () => {
  const actual = await vi.importActual<typeof import('@markdown-comments/core')>('@markdown-comments/core')
  return {
    ...actual,
    addComment: vi.fn((_md: string, _c: CommentData, _o: number) => 'updated-markdown'),
    updateComment: vi.fn((_md: string, _id: string, _u: Partial<CommentData>) => 'updated-markdown'),
    deleteComment: vi.fn((_md: string, _id: string) => 'updated-markdown'),
    addReply: vi.fn((_md: string, _id: string, _r: unknown) => 'updated-markdown'),
  }
})

import { CommentPopover } from '../../src/comment-popover'
import { addComment, updateComment, deleteComment, addReply, parseComments } from '@markdown-comments/core'

function makeStore(comments: ParsedComment[] = []) {
  return {
    getComments: vi.fn(() => comments),
    getById: vi.fn(),
    refresh: vi.fn(),
    onChange: vi.fn(() => () => {}),
  }
}

function makeComment(overrides: Partial<CommentData> = {}): CommentData {
  return {
    id: '1',
    type: 'comment',
    target: { exact: 'test text' },
    content: 'Test comment',
    created: { timestamp: '2025-02-09T12:00:00Z', author: 'tester' },
    status: 'open',
    ...overrides,
  }
}

function makeParsedComment(overrides: Partial<CommentData> = {}): ParsedComment {
  return { data: makeComment(overrides), sourceOffset: 0, sourceLength: 100 }
}

// The parser keeps `type` and `status` exactly as the file holds them, so parsing a
// payload is how a value the specification does not list reaches the popover.
function commentFromPayload(fields: Record<string, unknown>): CommentData {
  const data = { ...makeComment(), ...fields }
  const [parsed] = parseComments(`Some test text here.\n\n<!-- comment ${JSON.stringify(data)} -->\n`)
  if (!parsed) throw new Error('payload did not parse')
  return parsed.data
}

const anchorRect = new DOMRect(100, 100, 200, 20)
const context: SourceMapping = { targetExact: 'test text', prefix: 'before ', suffix: ' after' }

describe('CommentPopover', () => {
  let popover: CommentPopover
  let mockReloadContent: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.clearAllMocks()
    document.body.innerHTML = ''
    mockReloadContent = vi.fn()
    ;(globalThis as Record<string, unknown>).File = {
      editor: { getMarkdown: vi.fn(() => 'some test text here') },
      reloadContent: mockReloadContent,
    }
    // Mock window.confirm (happy-dom may not define it on globalThis)
    if (typeof globalThis.confirm !== 'function') {
      globalThis.confirm = () => true
    }
    vi.spyOn(globalThis, 'confirm').mockReturnValue(true)

    popover = new CommentPopover(makeStore() as never)
  })

  // --- Popover structure, positioning and dismissal ---

  describe('showCreate', () => {
    it('creates correct DOM structure', () => {
      popover.showCreate(anchorRect, 'test text', context)

      const el = document.querySelector('.typora-comment-popover')
      expect(el).not.toBeNull()
      expect(el?.querySelector('.typora-comment-type-select')).not.toBeNull()
      expect(el?.querySelector('.typora-comment-content')).not.toBeNull()
      expect(el?.querySelector('.typora-comment-reasoning')).not.toBeNull()
      expect(el?.querySelector('.typora-comment-submit')).not.toBeNull()
      expect(el?.querySelector('.typora-comment-cancel')).not.toBeNull()
      expect(el?.querySelector('.typora-comment-close')).not.toBeNull()
    })

    it('has all comment type options', () => {
      popover.showCreate(anchorRect, 'test text', context)

      const options = document.querySelectorAll('.typora-comment-type-select option')
      const values = Array.from(options).map(o => (o as HTMLOptionElement).value)
      expect(values).toEqual(['comment', 'suggestion', 'question', 'issue', 'praise'])
    })
  })

  describe('showView', () => {
    it('creates correct DOM structure', () => {
      const comment = makeComment()
      popover.showView(anchorRect, comment)

      const el = document.querySelector('.typora-comment-popover')
      expect(el).not.toBeNull()
      expect(el?.querySelector('.typora-comment-type-badge')).not.toBeNull()
      expect(el?.querySelector('.typora-comment-status-badge')).not.toBeNull()
      expect(el?.querySelector('.typora-comment-content-display')?.textContent).toBe('Test comment')
      expect(el?.querySelector('.typora-comment-author')?.textContent).toBe('tester')
    })

    it('displays reasoning when present', () => {
      const comment = makeComment({ reasoning: 'Because reasons' })
      popover.showView(anchorRect, comment)

      const reasoning = document.querySelector('.typora-comment-reasoning')
      expect(reasoning).not.toBeNull()
      expect(reasoning?.querySelector('.typora-comment-reasoning-text')?.textContent).toBe('Because reasons')
    })

    it('omits reasoning when absent', () => {
      const comment = makeComment({ reasoning: undefined })
      popover.showView(anchorRect, comment)

      expect(document.querySelector('.typora-comment-reasoning')).toBeNull()
    })

    it('displays replies in order', () => {
      const comment = makeComment({
        replies: [
          { id: '1', content: 'First reply', created: { timestamp: '2025-02-09T13:00:00Z', author: 'alice' } },
          { id: '2', content: 'Second reply', created: { timestamp: '2025-02-09T14:00:00Z', author: 'bob' } },
        ],
      })
      popover.showView(anchorRect, comment)

      const replies = document.querySelectorAll('.typora-comment-reply')
      expect(replies.length).toBe(2)
      expect(replies[0].querySelector('.typora-comment-reply-content')?.textContent).toBe('First reply')
      expect(replies[1].querySelector('.typora-comment-reply-content')?.textContent).toBe('Second reply')
    })

    it('shows correct type badge', () => {
      popover.showView(anchorRect, makeComment({ type: 'suggestion' }))
      const badge = document.querySelector('.typora-comment-type-badge')
      expect(badge?.classList.contains('typora-comment-type-suggestion')).toBe(true)
      expect(badge?.textContent).toContain('Suggestion')
    })

    it('shows correct status badge', () => {
      popover.showView(anchorRect, makeComment({ status: 'resolved' }))
      const badge = document.querySelector('.typora-comment-status-badge')
      expect(badge?.classList.contains('typora-comment-status-resolved')).toBe(true)
      expect(badge?.textContent).toContain('Resolved')
    })

    it('shows an unrecognized type and status as an open comment', () => {
      popover.showView(anchorRect, commentFromPayload({ type: 'nonsense', status: 'nonsense' }))

      const typeBadge = document.querySelector('.typora-comment-type-badge')
      expect(Array.from(typeBadge?.classList ?? [])).toEqual(['typora-comment-type-badge', 'typora-comment-type-comment'])
      expect(typeBadge?.textContent).toContain('Comment')
      const statusBadge = document.querySelector('.typora-comment-status-badge')
      expect(Array.from(statusBadge?.classList ?? [])).toEqual(['typora-comment-status-badge', 'typora-comment-status-open'])
      expect(document.querySelector('.typora-comment-resolve')?.textContent).toBe('Resolve')
    })

    it('shows an unrecognized type and status as an open comment in the stacked view', () => {
      popover.showStacked(anchorRect, [makeComment({ id: '1' }), commentFromPayload({ id: '2', type: 'nonsense', status: 'nonsense' })])

      const section = document.querySelector('.typora-comment-stacked-section[data-comment-id="2"]')
      expect(section?.querySelector('.typora-comment-type-badge')?.classList.contains('typora-comment-type-comment')).toBe(true)
      expect(section?.querySelector('.typora-comment-status-badge')?.classList.contains('typora-comment-status-open')).toBe(true)
    })
  })

  describe('hide', () => {
    it('removes popover from DOM', () => {
      popover.showCreate(anchorRect, 'test', context)
      expect(document.querySelector('.typora-comment-popover')).not.toBeNull()

      popover.hide()
      expect(document.querySelector('.typora-comment-popover')).toBeNull()
    })

    it('sets isVisible to false', () => {
      popover.showCreate(anchorRect, 'test', context)
      expect(popover.isVisible).toBe(true)

      popover.hide()
      expect(popover.isVisible).toBe(false)
    })
  })

  describe('positioning', () => {
    it('positions below anchor by default', () => {
      popover.showCreate(anchorRect, 'test', context)
      const el = document.querySelector('.typora-comment-popover') as HTMLElement
      const top = parseInt(el.style.top)
      expect(top).toBeGreaterThan(anchorRect.bottom)
    })

    it('uses fixed positioning', () => {
      popover.showCreate(anchorRect, 'test', context)
      const el = document.querySelector('.typora-comment-popover') as HTMLElement
      expect(el.style.position).toBe('fixed')
    })
  })

  describe('global listeners', () => {
    it('hides on Escape key', () => {
      popover.showCreate(anchorRect, 'test', context)
      expect(popover.isVisible).toBe(true)

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      expect(popover.isVisible).toBe(false)
    })

    it('close button hides popover', () => {
      popover.showCreate(anchorRect, 'test', context)
      const closeBtn = document.querySelector('.typora-comment-close') as HTMLElement
      closeBtn.click()
      expect(popover.isVisible).toBe(false)
    })
  })

  describe('destroy', () => {
    it('cleans up DOM and listeners', () => {
      popover.showCreate(anchorRect, 'test', context)
      popover.destroy()
      expect(document.querySelector('.typora-comment-popover')).toBeNull()
      expect(popover.isVisible).toBe(false)
    })
  })

  // --- Creating a comment ---

  describe('create mode submission', () => {
    it('creates comment with correct data', () => {
      popover.showCreate(anchorRect, 'test text', context)

      const textarea = document.querySelector('.typora-comment-content') as HTMLTextAreaElement
      textarea.value = 'My comment'

      const submitBtn = document.querySelector('.typora-comment-submit') as HTMLElement
      submitBtn.click()

      expect(addComment).toHaveBeenCalledOnce()
      const [, comment] = vi.mocked(addComment).mock.calls[0]
      expect(comment.id).toBe('1')
      expect(comment.type).toBe('comment')
      expect(comment.content).toBe('My comment')
      expect(comment.target.exact).toBe('test text')
      expect(comment.target.prefix).toBe('before ')
      expect(comment.target.suffix).toBe(' after')
      expect(comment.status).toBe('open')
      expect(comment.created.timestamp).toBeTruthy()
    })

    it('generates incremental IDs', () => {
      const store = makeStore([makeParsedComment({ id: '3' }), makeParsedComment({ id: '5' })])
      popover = new CommentPopover(store as never)

      popover.showCreate(anchorRect, 'test text', context)
      ;(document.querySelector('.typora-comment-content') as HTMLTextAreaElement).value = 'test'
      ;(document.querySelector('.typora-comment-submit') as HTMLElement).click()

      const [, comment] = vi.mocked(addComment).mock.calls[0]
      expect(comment.id).toBe('6')
    })

    it('inserts comment after correct occurrence when text repeats', () => {
      const repeatedMd = '## Section A\n\nThe fox.\n\n## Section B\n\nThe fox.'
      ;(window as any).File = {
        editor: { getMarkdown: vi.fn(() => repeatedMd) },
        reloadContent: vi.fn(),
      }
      const store = makeStore([])
      const p = new CommentPopover(store as never)
      const ctx = { targetExact: 'The fox.', prefix: '## Section B\n\n', suffix: '' }
      p.showCreate(anchorRect, 'The fox.', ctx)
      ;(document.querySelector('.typora-comment-content') as HTMLTextAreaElement).value = 'On section B'
      ;(document.querySelector('.typora-comment-submit') as HTMLElement).click()

      expect(addComment).toHaveBeenCalledOnce()
      const [md, comment, offset] = vi.mocked(addComment).mock.calls[0]
      // Comment should be inserted after the SECOND occurrence (Section B), not the first
      const secondIdx = repeatedMd.indexOf('The fox.', repeatedMd.indexOf('The fox.') + 1)
      expect(offset).toBeGreaterThanOrEqual(secondIdx)
      expect(comment.target.prefix).toBe('## Section B\n\n')
    })

    it('calls File.reloadContent after submission', () => {
      popover.showCreate(anchorRect, 'test text', context)
      ;(document.querySelector('.typora-comment-content') as HTMLTextAreaElement).value = 'test'
      ;(document.querySelector('.typora-comment-submit') as HTMLElement).click()

      expect(mockReloadContent).toHaveBeenCalledWith('updated-markdown', false, true, false, true)
    })

    it('hides popover after successful submission', () => {
      popover.showCreate(anchorRect, 'test text', context)
      ;(document.querySelector('.typora-comment-content') as HTMLTextAreaElement).value = 'test'
      ;(document.querySelector('.typora-comment-submit') as HTMLElement).click()

      expect(popover.isVisible).toBe(false)
    })

    it('does not submit with empty content', () => {
      popover.showCreate(anchorRect, 'test text', context)
      ;(document.querySelector('.typora-comment-submit') as HTMLElement).click()

      expect(addComment).not.toHaveBeenCalled()
    })

    it('shows warning when target text is gone', () => {
      ;(globalThis as Record<string, unknown>).File = {
        editor: { getMarkdown: vi.fn(() => 'different text') },
        reloadContent: mockReloadContent,
      }
      popover.showCreate(anchorRect, 'test text', context)
      ;(document.querySelector('.typora-comment-content') as HTMLTextAreaElement).value = 'test'
      ;(document.querySelector('.typora-comment-submit') as HTMLElement).click()

      expect(addComment).not.toHaveBeenCalled()
      expect(document.querySelector('.typora-comment-warning')).not.toBeNull()
    })

    it('submits on Cmd+Enter', () => {
      popover.showCreate(anchorRect, 'test text', context)
      const textarea = document.querySelector('.typora-comment-content') as HTMLTextAreaElement
      textarea.value = 'test'
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true }))

      expect(addComment).toHaveBeenCalledOnce()
    })

    it('includes reasoning when provided', () => {
      popover.showCreate(anchorRect, 'test text', context)
      ;(document.querySelector('.typora-comment-content') as HTMLTextAreaElement).value = 'test'
      ;(document.querySelector('.typora-comment-reasoning-text') as HTMLTextAreaElement).value = 'my reasoning'
      ;(document.querySelector('.typora-comment-submit') as HTMLElement).click()

      const [, comment] = vi.mocked(addComment).mock.calls[0]
      expect(comment.reasoning).toBe('my reasoning')
    })

    it('uses selected comment type', () => {
      popover.showCreate(anchorRect, 'test text', context)
      ;(document.querySelector('.typora-comment-type-select') as HTMLSelectElement).value = 'suggestion'
      ;(document.querySelector('.typora-comment-content') as HTMLTextAreaElement).value = 'test'
      ;(document.querySelector('.typora-comment-submit') as HTMLElement).click()

      const [, comment] = vi.mocked(addComment).mock.calls[0]
      expect(comment.type).toBe('suggestion')
    })
  })

  // --- Stacked view of overlapping comments ---

  describe('stacked view', () => {
    it('shows multiple comments', () => {
      const comments = [makeComment({ id: '1' }), makeComment({ id: '2', type: 'issue' })]
      popover.showStacked(anchorRect, comments)

      const sections = document.querySelectorAll('.typora-comment-stacked-section')
      expect(sections.length).toBe(2)
      expect(sections[0].getAttribute('data-comment-id')).toBe('1')
      expect(sections[1].getAttribute('data-comment-id')).toBe('2')
    })

    it('shows comment count in header', () => {
      popover.showStacked(anchorRect, [makeComment({ id: '1' }), makeComment({ id: '2' })])
      expect(document.querySelector('.typora-comment-stacked-label')?.textContent).toBe('2 comments')
    })
  })

  // --- Comment and reply actions ---

  describe('edit action', () => {
    it('replaces content with textarea', () => {
      popover.showView(anchorRect, makeComment())
      ;(document.querySelector('.typora-comment-edit') as HTMLElement).click()

      const textarea = document.querySelector('.typora-comment-edit-textarea') as HTMLTextAreaElement
      expect(textarea).not.toBeNull()
      expect(textarea.value).toBe('Test comment')
    })

    it('saves edited content', () => {
      popover.showView(anchorRect, makeComment())
      ;(document.querySelector('.typora-comment-edit') as HTMLElement).click()

      const textarea = document.querySelector('.typora-comment-edit-textarea') as HTMLTextAreaElement
      textarea.value = 'Updated comment'
      ;(document.querySelector('.typora-comment-save') as HTMLElement).click()

      expect(updateComment).toHaveBeenCalledWith('some test text here', '1', { content: 'Updated comment', type: 'comment' })
      expect(mockReloadContent).toHaveBeenCalled()
    })
  })

  describe('reply action', () => {
    it('shows reply form', () => {
      popover.showView(anchorRect, makeComment())
      ;(document.querySelector('.typora-comment-reply-btn') as HTMLElement).click()

      expect(document.querySelector('.typora-comment-reply-form')).not.toBeNull()
      expect(document.querySelector('.typora-comment-reply-textarea')).not.toBeNull()
    })

    it('submits reply', () => {
      popover.showView(anchorRect, makeComment())
      ;(document.querySelector('.typora-comment-reply-btn') as HTMLElement).click()

      const textarea = document.querySelector('.typora-comment-reply-textarea') as HTMLTextAreaElement
      textarea.value = 'My reply'
      ;(document.querySelector('.typora-comment-reply-submit') as HTMLElement).click()

      expect(addReply).toHaveBeenCalledOnce()
      const [, commentId, reply] = vi.mocked(addReply).mock.calls[0]
      expect(commentId).toBe('1')
      expect(reply.content).toBe('My reply')
      expect(reply.id).toBe('1|1')
    })
  })

  describe('edit reply action', () => {
    it('replaces reply content with textarea', () => {
      const comment = makeComment({
        replies: [{ id: '1', content: 'Original reply', created: { timestamp: '2025-02-09T13:00:00Z', author: 'alice' } }],
      })
      popover.showView(anchorRect, comment)
      ;(document.querySelector('.typora-comment-reply-edit') as HTMLElement).click()

      const textarea = document.querySelector('.typora-comment-reply-edit-textarea') as HTMLTextAreaElement
      expect(textarea).not.toBeNull()
      expect(textarea.value).toBe('Original reply')
    })

    it('saves edited reply', () => {
      const comment = makeComment({
        replies: [{ id: '1', content: 'Original reply', created: { timestamp: '2025-02-09T13:00:00Z', author: 'alice' } }],
      })
      popover.showView(anchorRect, comment)
      ;(document.querySelector('.typora-comment-reply-edit') as HTMLElement).click()

      const textarea = document.querySelector('.typora-comment-reply-edit-textarea') as HTMLTextAreaElement
      textarea.value = 'Updated reply'
      const saveBtn = document.querySelector('.typora-comment-reply-meta button') as HTMLElement
      saveBtn.click()

      expect(updateComment).toHaveBeenCalledWith('some test text here', '1', {
        replies: [{ id: '1', content: 'Updated reply', created: { timestamp: '2025-02-09T13:00:00Z', author: 'alice' } }],
      })
    })
  })

  describe('delete reply action', () => {
    it('removes reply from thread', () => {
      const comment = makeComment({
        replies: [
          { id: '1', content: 'Reply 1', created: { timestamp: '2025-02-09T13:00:00Z', author: 'alice' } },
          { id: '2', content: 'Reply 2', created: { timestamp: '2025-02-09T14:00:00Z', author: 'bob' } },
        ],
      })
      popover.showView(anchorRect, comment)
      ;(document.querySelector('.typora-comment-reply-delete') as HTMLElement).click()

      expect(updateComment).toHaveBeenCalledWith('some test text here', '1', {
        replies: [{ id: '2', content: 'Reply 2', created: { timestamp: '2025-02-09T14:00:00Z', author: 'bob' } }],
      })
    })
  })

  describe('resolve action', () => {
    it('toggles status to resolved', () => {
      popover.showView(anchorRect, makeComment({ status: 'open' }))
      ;(document.querySelector('.typora-comment-resolve') as HTMLElement).click()

      expect(updateComment).toHaveBeenCalledWith('some test text here', '1', { status: 'resolved' })
    })

    it('toggles status back to open', () => {
      popover.showView(anchorRect, makeComment({ status: 'resolved' }))
      ;(document.querySelector('.typora-comment-resolve') as HTMLElement).click()

      expect(updateComment).toHaveBeenCalledWith('some test text here', '1', { status: 'open' })
    })

    it('shows correct button text for resolved', () => {
      popover.showView(anchorRect, makeComment({ status: 'resolved' }))
      expect((document.querySelector('.typora-comment-resolve') as HTMLElement).textContent).toBe('Unresolve')
    })
  })

  describe('archive action', () => {
    it('sets status to archived', () => {
      popover.showView(anchorRect, makeComment())
      ;(document.querySelector('.typora-comment-archive') as HTMLElement).click()

      expect(updateComment).toHaveBeenCalledWith('some test text here', '1', { status: 'archived' })
    })

    it('hides popover after archive', () => {
      popover.showView(anchorRect, makeComment())
      ;(document.querySelector('.typora-comment-archive') as HTMLElement).click()

      expect(popover.isVisible).toBe(false)
    })
  })

  describe('delete action', () => {
    it('deletes comment after confirmation', () => {
      popover.showView(anchorRect, makeComment())
      ;(document.querySelector('.typora-comment-delete') as HTMLElement).click()

      expect(deleteComment).toHaveBeenCalledWith('some test text here', '1')
      expect(mockReloadContent).toHaveBeenCalled()
    })

    it('does not delete when confirmation cancelled', () => {
      vi.spyOn(globalThis, 'confirm').mockReturnValue(false)
      popover.showView(anchorRect, makeComment())
      ;(document.querySelector('.typora-comment-delete') as HTMLElement).click()

      expect(deleteComment).not.toHaveBeenCalled()
    })

    it('hides popover after delete', () => {
      popover.showView(anchorRect, makeComment())
      ;(document.querySelector('.typora-comment-delete') as HTMLElement).click()

      expect(popover.isVisible).toBe(false)
    })
  })

  // --- Regression tests ---

  describe('edit does not close popover', () => {
    it('popover stays open when Edit button replaces action buttons', () => {
      popover.showView(anchorRect, makeComment())
      expect(popover.isVisible).toBe(true)

      // Click Edit — this removes the Edit button from DOM and replaces actions
      ;(document.querySelector('.typora-comment-edit') as HTMLElement).click()

      // The click-outside handler should NOT fire because the removed button
      // is no longer connected to the document
      expect(popover.isVisible).toBe(true)
      expect(document.querySelector('.typora-comment-edit-textarea')).not.toBeNull()
    })

    it('popover stays open when reply Edit button is clicked', () => {
      const comment = makeComment({
        replies: [{ id: '1', content: 'A reply', created: { timestamp: '2025-02-09T13:00:00Z', author: 'alice' } }],
      })
      popover.showView(anchorRect, comment)

      ;(document.querySelector('.typora-comment-reply-edit') as HTMLElement).click()

      expect(popover.isVisible).toBe(true)
      expect(document.querySelector('.typora-comment-reply-edit-textarea')).not.toBeNull()
    })
  })

  describe('comment type editable in edit mode', () => {
    it('edit mode shows type dropdown', () => {
      popover.showView(anchorRect, makeComment({ type: 'suggestion' }))
      ;(document.querySelector('.typora-comment-edit') as HTMLElement).click()

      const select = document.querySelector('.typora-comment-edit-wrapper .typora-comment-type-select') as HTMLSelectElement
      expect(select).not.toBeNull()
      expect(select.value).toBe('suggestion')
    })

    it('saving edit updates the type', () => {
      popover.showView(anchorRect, makeComment({ type: 'comment' }))
      ;(document.querySelector('.typora-comment-edit') as HTMLElement).click()

      const select = document.querySelector('.typora-comment-edit-wrapper .typora-comment-type-select') as HTMLSelectElement
      select.value = 'issue'
      ;(document.querySelector('.typora-comment-edit-textarea') as HTMLTextAreaElement).value = 'updated'
      ;(document.querySelector('.typora-comment-save') as HTMLElement).click()

      expect(updateComment).toHaveBeenCalledWith('some test text here', '1', { content: 'updated', type: 'issue' })
    })
  })

  describe('reloadAndHide calls onContentChanged', () => {
    it('onContentChanged callback fires after submission', () => {
      const onChanged = vi.fn()
      popover = new CommentPopover(makeStore() as never, onChanged)

      popover.showCreate(anchorRect, 'test text', context)
      ;(document.querySelector('.typora-comment-content') as HTMLTextAreaElement).value = 'test'

      vi.useFakeTimers()
      ;(document.querySelector('.typora-comment-submit') as HTMLElement).click()
      vi.advanceTimersByTime(300)
      expect(onChanged).toHaveBeenCalled()
      vi.useRealTimers()
    })

    it('onContentChanged fires after resolve', () => {
      const onChanged = vi.fn()
      popover = new CommentPopover(makeStore() as never, onChanged)

      popover.showView(anchorRect, makeComment())

      vi.useFakeTimers()
      ;(document.querySelector('.typora-comment-resolve') as HTMLElement).click()
      vi.advanceTimersByTime(300)
      expect(onChanged).toHaveBeenCalled()
      vi.useRealTimers()
    })
  })

  describe('Enter to submit reply', () => {
    it('Enter key submits reply', () => {
      popover.showView(anchorRect, makeComment())
      ;(document.querySelector('.typora-comment-reply-btn') as HTMLElement).click()

      const textarea = document.querySelector('.typora-comment-reply-textarea') as HTMLTextAreaElement
      textarea.value = 'My reply'
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))

      expect(addReply).toHaveBeenCalledOnce()
    })

    it('Shift+Enter does not submit reply', () => {
      popover.showView(anchorRect, makeComment())
      ;(document.querySelector('.typora-comment-reply-btn') as HTMLElement).click()

      const textarea = document.querySelector('.typora-comment-reply-textarea') as HTMLTextAreaElement
      textarea.value = 'My reply'
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }))

      expect(addReply).not.toHaveBeenCalled()
    })
  })

  describe('submitCreate repeated text disambiguation', () => {
    it('inserts comment after second occurrence when prefix disambiguates', () => {
      const markdown = '## Section A\n\nThe fox jumps.\n\n## Section B\n\nThe fox jumps.'
      ;(window as any).File = {
        editor: { getMarkdown: vi.fn(() => markdown) },
        reloadContent: vi.fn(),
      }
      const store = makeStore([])
      const p = new CommentPopover(store as never)
      const ctx = { targetExact: 'The fox jumps.', prefix: '## Section B\n\n', suffix: '' }
      
      p.showCreate(anchorRect, 'The fox jumps.', ctx)
      ;(document.querySelector('.typora-comment-content') as HTMLTextAreaElement).value = 'Comment on second'
      ;(document.querySelector('.typora-comment-submit') as HTMLElement).click()

      expect(addComment).toHaveBeenCalledOnce()
      const afterBlockOffset = vi.mocked(addComment).mock.calls[0][2]
      const secondIdx = markdown.indexOf('The fox jumps.', markdown.indexOf('The fox jumps.') + 1)
      expect(afterBlockOffset).toBeGreaterThanOrEqual(secondIdx)
    })

    it('inserts comment after second occurrence when suffix disambiguates', () => {
      const markdown = 'Hello world. First.\n\nHello world. Second.'
      ;(window as any).File = {
        editor: { getMarkdown: vi.fn(() => markdown) },
        reloadContent: vi.fn(),
      }
      const store = makeStore([])
      const p = new CommentPopover(store as never)
      const ctx = { targetExact: 'Hello world.', prefix: '', suffix: ' Second.' }
      
      p.showCreate(anchorRect, 'Hello world.', ctx)
      ;(document.querySelector('.typora-comment-content') as HTMLTextAreaElement).value = 'Comment on second'
      ;(document.querySelector('.typora-comment-submit') as HTMLElement).click()

      expect(addComment).toHaveBeenCalledOnce()
      const afterBlockOffset = vi.mocked(addComment).mock.calls[0][2]
      const secondIdx = markdown.indexOf('Hello world.', markdown.indexOf('Hello world.') + 1)
      expect(afterBlockOffset).toBeGreaterThanOrEqual(secondIdx)
    })

    it('inserts comment after second occurrence when both prefix and suffix match', () => {
      const markdown = '## A\n\nSame text here.\n\n## B\n\nSame text here.'
      ;(window as any).File = {
        editor: { getMarkdown: vi.fn(() => markdown) },
        reloadContent: vi.fn(),
      }
      const store = makeStore([])
      const p = new CommentPopover(store as never)
      const ctx = { targetExact: 'Same text here.', prefix: '## B\n\n', suffix: '' }
      
      p.showCreate(anchorRect, 'Same text here.', ctx)
      ;(document.querySelector('.typora-comment-content') as HTMLTextAreaElement).value = 'Comment on second'
      ;(document.querySelector('.typora-comment-submit') as HTMLElement).click()

      expect(addComment).toHaveBeenCalledOnce()
      const afterBlockOffset = vi.mocked(addComment).mock.calls[0][2]
      const secondIdx = markdown.indexOf('Same text here.', markdown.indexOf('Same text here.') + 1)
      expect(afterBlockOffset).toBeGreaterThanOrEqual(secondIdx)
    })

    it('falls back to first occurrence when no prefix/suffix provided', () => {
      const markdown = 'Repeated.\n\nRepeated.'
      ;(window as any).File = {
        editor: { getMarkdown: vi.fn(() => markdown) },
        reloadContent: vi.fn(),
      }
      const store = makeStore([])
      const p = new CommentPopover(store as never)
      const ctx = { targetExact: 'Repeated.', prefix: '', suffix: '' }
      
      p.showCreate(anchorRect, 'Repeated.', ctx)
      ;(document.querySelector('.typora-comment-content') as HTMLTextAreaElement).value = 'Comment on first'
      ;(document.querySelector('.typora-comment-submit') as HTMLElement).click()

      expect(addComment).toHaveBeenCalledOnce()
      const afterBlockOffset = vi.mocked(addComment).mock.calls[0][2]
      const firstIdx = markdown.indexOf('Repeated.')
      const secondIdx = markdown.indexOf('Repeated.', firstIdx + 1)
      expect(afterBlockOffset).toBeLessThan(secondIdx)
    })

    it('inserts after middle occurrence in three-occurrence document', () => {
      const markdown = 'Same.\n\nBefore same. Same. After.\n\nSame.'
      ;(window as any).File = {
        editor: { getMarkdown: vi.fn(() => markdown) },
        reloadContent: vi.fn(),
      }
      const store = makeStore([])
      const p = new CommentPopover(store as never)
      const ctx = { targetExact: 'Same.', prefix: 'Before same. ', suffix: ' After.' }
      
      p.showCreate(anchorRect, 'Same.', ctx)
      ;(document.querySelector('.typora-comment-content') as HTMLTextAreaElement).value = 'Comment on middle'
      ;(document.querySelector('.typora-comment-submit') as HTMLElement).click()

      expect(addComment).toHaveBeenCalledOnce()
      const afterBlockOffset = vi.mocked(addComment).mock.calls[0][2]
      const firstIdx = markdown.indexOf('Same.')
      const middleIdx = markdown.indexOf('Same.', firstIdx + 1)
      expect(afterBlockOffset).toBeGreaterThanOrEqual(middleIdx)
    })
  })
})


// ---------------------------------------------------------------------------
// Cross-block submitCreate — multi-block targetExact insertion
// ---------------------------------------------------------------------------

describe('CommentPopover cross-block submitCreate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    document.body.innerHTML = ''
  })

  it('multi-block targetExact: comment block inserted after the LAST block in the selection', () => {
    const md = 'First paragraph.\n\nSecond paragraph.\n\nAfter section.'
    ;(window as any).File = {
      editor: { getMarkdown: vi.fn(() => md) },
      reloadContent: vi.fn(),
    }

    const store = makeStore([])
    const p = new CommentPopover(store as never)

    // Multi-block targetExact spans first + second paragraph (sliced from md)
    const targetExact = 'First paragraph.\n\nSecond paragraph.'
    const ctx: SourceMapping = {
      targetExact,
      prefix: '',
      suffix: '\n\nAfter section.',
    }

    p.showCreate(anchorRect, targetExact, ctx)
    ;(document.querySelector('.typora-comment-content') as HTMLTextAreaElement).value = 'Comment on both paragraphs'
    ;(document.querySelector('.typora-comment-submit') as HTMLElement).click()

    expect(addComment).toHaveBeenCalledOnce()
    const [, comment, offset] = vi.mocked(addComment).mock.calls[0]
    expect(comment.target.exact).toBe(targetExact)

    // afterBlockOffset must be at the gap AFTER the last block in the selection.
    // Index of the gap right after "Second paragraph." is the same as where
    // "\n\nAfter section." starts.
    const expectedOffset = md.indexOf('\n\nAfter section.')
    expect(offset).toBe(expectedOffset)
  })
})
