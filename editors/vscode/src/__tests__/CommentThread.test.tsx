// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { CommentThread } from '../webview/CommentThread'
import type { WebviewComment } from '../protocol/messages'
import { webviewCommentFromPayload } from './crafted-comment'

afterEach(cleanup)

function makeComment(overrides: Partial<WebviewComment> = {}): WebviewComment {
  return {
    id: 'c-1',
    type: 'comment',
    content: 'Test content',
    status: 'open',
    created: { timestamp: '2025-01-01T00:00:00Z', author: 'alice' },
    replies: [],
    target: { exact: 'target text' },
    anchored: true,
    ...overrides,
  }
}

describe('CommentThread', () => {
  it('renders comment content, type, author, target excerpt', () => {
    render(<CommentThread comment={makeComment()} highlighted={false} onMessage={vi.fn()} />)
    expect(screen.getByText('Test content')).toBeTruthy()
    expect(screen.getByText('comment')).toBeTruthy()
    expect(screen.getByText(/alice/)).toBeTruthy()
    expect(screen.getByText('"target text"')).toBeTruthy()
  })

  it('renders replies in order', () => {
    const comment = makeComment({
      replies: [
        { id: 'r1', content: 'First reply', created: { timestamp: '2025-01-01T01:00:00Z', author: 'bob' } },
        { id: 'r2', content: 'Second reply', created: { timestamp: '2025-01-01T02:00:00Z', author: 'carol' } },
      ],
    })
    render(<CommentThread comment={comment} highlighted={false} onMessage={vi.fn()} />)
    const body = document.body.textContent || ''
    expect(body.indexOf('First reply')).toBeLessThan(body.indexOf('Second reply'))
  })

  it('shows reply count', () => {
    const comment = makeComment({
      replies: [
        { id: 'r1', content: 'Reply', created: { timestamp: '2025-01-01T01:00:00Z' } },
      ],
    })
    render(<CommentThread comment={comment} highlighted={false} onMessage={vi.fn()} />)
    expect(screen.getByText('1 reply')).toBeTruthy()
  })

  it('shows resolved badge for resolved comments', () => {
    render(<CommentThread comment={makeComment({ status: 'resolved' })} highlighted={false} onMessage={vi.fn()} />)
    expect(screen.getByText('resolved')).toBeTruthy()
  })

  it('shows Go to button for anchored comments', () => {
    render(<CommentThread comment={makeComment({ anchored: true })} highlighted={false} onMessage={vi.fn()} />)
    expect(screen.getByLabelText(/go to/i)).toBeTruthy()
  })

  it('does NOT show Go to button for unanchored comments', () => {
    render(<CommentThread comment={makeComment({ anchored: false })} highlighted={false} onMessage={vi.fn()} />)
    expect(screen.queryByLabelText(/go to/i)).toBeNull()
  })

  it('clicking Go to sends comment:navigate message', () => {
    const onMessage = vi.fn()
    render(<CommentThread comment={makeComment({ id: 'nav-1' })} highlighted={false} onMessage={onMessage} />)
    fireEvent.click(screen.getByLabelText(/go to/i))
    expect(onMessage).toHaveBeenCalledWith({ type: 'comment:navigate', commentId: 'nav-1' })
  })

  it('shows resolve/edit/archive/delete action buttons', () => {
    render(<CommentThread comment={makeComment()} highlighted={false} onMessage={vi.fn()} />)
    expect(screen.getByLabelText('Resolve comment')).toBeTruthy()
    expect(screen.getByLabelText('Edit comment')).toBeTruthy()
    expect(screen.getByLabelText('Archive comment')).toBeTruthy()
    expect(screen.getByLabelText('Delete comment')).toBeTruthy()
  })

  it('clicking resolve sends comment:resolve message', () => {
    const onMessage = vi.fn()
    render(<CommentThread comment={makeComment({ id: 'res-1' })} highlighted={false} onMessage={onMessage} />)
    fireEvent.click(screen.getByLabelText('Resolve comment'))
    expect(onMessage).toHaveBeenCalledWith({ type: 'comment:resolve', commentId: 'res-1' })
  })

  it('clicking delete shows confirmation, clicking Yes sends comment:delete', () => {
    const onMessage = vi.fn()
    render(<CommentThread comment={makeComment({ id: 'del-1' })} highlighted={false} onMessage={onMessage} />)
    fireEvent.click(screen.getByLabelText('Delete comment'))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete' }))
    expect(onMessage).toHaveBeenCalledWith({ type: 'comment:delete', commentId: 'del-1' })
  })

  it('clicking delete confirmation No cancels', () => {
    const onMessage = vi.fn()
    render(<CommentThread comment={makeComment()} highlighted={false} onMessage={onMessage} />)
    fireEvent.click(screen.getByLabelText('Delete comment'))
    expect(screen.getByText(/delete this comment/i)).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Cancel'))
    expect(screen.getByLabelText('Delete comment')).toBeTruthy()
  })

  it('shows reasoning when present', () => {
    render(<CommentThread comment={makeComment({ reasoning: 'Because reasons' })} highlighted={false} onMessage={vi.fn()} />)
    expect(screen.getByText(/because reasons/i)).toBeTruthy()
  })

  it('does not show reasoning when absent', () => {
    render(<CommentThread comment={makeComment({ reasoning: undefined })} highlighted={false} onMessage={vi.fn()} />)
    expect(screen.queryByText('Because reasons')).toBeNull()
    expect(document.querySelector('.thread-reasoning')).toBeNull()
  })

  it('Escape key dismisses reply form', async () => {
    render(<CommentThread comment={makeComment()} highlighted={false} onMessage={vi.fn()} />)
    fireEvent.click(screen.getByText(/reply/i))
    expect(screen.getByLabelText('Reply content')).toBeTruthy()
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByLabelText('Reply content')).toBeNull())
  })

  it('Escape key dismisses edit form', async () => {
    render(<CommentThread comment={makeComment()} highlighted={false} onMessage={vi.fn()} />)
    fireEvent.click(screen.getByLabelText('Edit comment'))
    expect(screen.getByLabelText('Comment content')).toBeTruthy()
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('button', { name: /save/i })).toBeNull())
  })

  it('edit mode shows form with pre-filled content and submits comment:edit', () => {
    const onMessage = vi.fn()
    render(<CommentThread comment={makeComment({ id: 'e-1', content: 'Original' })} highlighted={false} onMessage={onMessage} />)
    fireEvent.click(screen.getByLabelText('Edit comment'))
    const textarea = screen.getByLabelText('Comment content') as HTMLTextAreaElement
    expect(textarea.value).toBe('Original')
    fireEvent.change(textarea, { target: { value: 'Edited' } })
    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    expect(onMessage).toHaveBeenCalledWith({ type: 'comment:edit', commentId: 'e-1', content: 'Edited', commentType: 'comment', reasoning: undefined })
  })

  it('reply form submits comment:reply', () => {
    const onMessage = vi.fn()
    render(<CommentThread comment={makeComment({ id: 'rp-1' })} highlighted={false} onMessage={onMessage} />)
    fireEvent.click(screen.getByText(/reply/i))
    fireEvent.change(screen.getByLabelText('Reply content'), { target: { value: 'My reply' } })
    fireEvent.click(screen.getByRole('button', { name: /reply/i }))
    expect(onMessage).toHaveBeenCalledWith({ type: 'comment:reply', commentId: 'rp-1', content: 'My reply' })
  })

  it('renders multiple replies with correct count', () => {
    const comment = makeComment({
      replies: [
        { id: 'r1', content: 'Reply one', created: { timestamp: '2025-01-01T01:00:00Z', author: 'bob' } },
        { id: 'r2', content: 'Reply two', created: { timestamp: '2025-01-01T02:00:00Z', author: 'carol' } },
      ],
    })
    render(<CommentThread comment={comment} highlighted={false} onMessage={vi.fn()} />)
    expect(screen.getByText('Reply one')).toBeTruthy()
    expect(screen.getByText('Reply two')).toBeTruthy()
    expect(screen.getByText('2 replies')).toBeTruthy()
  })

  it('clicking archive shows confirmation and sends comment:archive', () => {
    const onMessage = vi.fn()
    render(<CommentThread comment={makeComment({ id: 'arc-1' })} highlighted={false} onMessage={onMessage} />)
    fireEvent.click(screen.getByLabelText('Archive comment'))
    expect(screen.getByText(/archive this comment/i)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm archive' }))
    expect(onMessage).toHaveBeenCalledWith({ type: 'comment:archive', commentId: 'arc-1' })
  })

  it('clicking reopen sends comment:unresolve message', () => {
    const onMessage = vi.fn()
    render(<CommentThread comment={makeComment({ id: 'test-1', status: 'resolved' })} highlighted={false} onMessage={onMessage} />)
    fireEvent.click(screen.getByLabelText('Reopen comment'))
    expect(onMessage).toHaveBeenCalledWith({ type: 'comment:unresolve', commentId: 'test-1' })
  })

  it('highlighted prop applies highlight class', () => {
    render(<CommentThread comment={makeComment({ id: 'hl-1' })} highlighted={true} onMessage={vi.fn()} />)
    const el = document.querySelector('[data-comment-id="hl-1"]')
    expect(el?.classList.contains('highlight')).toBe(true)
  })

  it('falls back to unknown when author is undefined', () => {
    render(<CommentThread comment={makeComment({ created: { timestamp: '2025-01-01T00:00:00Z', author: undefined } })} highlighted={false} onMessage={vi.fn()} />)
    expect(screen.getByText(/unknown/)).toBeTruthy()
  })

  it('reply form hides after submit', () => {
    const onMessage = vi.fn()
    render(<CommentThread comment={makeComment()} highlighted={false} onMessage={onMessage} />)
    fireEvent.click(screen.getByText(/reply/i))
    expect(screen.getByLabelText('Reply content')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Reply content'), { target: { value: 'A reply' } })
    fireEvent.click(screen.getByRole('button', { name: /reply/i }))
    expect(screen.queryByLabelText('Reply content')).toBeNull()
  })

  it('hides action buttons while editing', () => {
    render(<CommentThread comment={makeComment()} highlighted={false} onMessage={vi.fn()} />)
    fireEvent.click(screen.getByLabelText('Edit comment'))
    expect(screen.queryByLabelText('Edit comment')).toBeNull()
    expect(screen.queryByLabelText('Resolve comment')).toBeNull()
    expect(screen.queryByLabelText('Archive comment')).toBeNull()
    expect(screen.queryByLabelText('Delete comment')).toBeNull()
  })

  it('reply shows edit and delete buttons', () => {
    const comment = makeComment({
      replies: [
        { id: 'r1', content: 'A reply', created: { timestamp: '2025-01-01T01:00:00Z', author: 'bob' } },
      ],
    })
    render(<CommentThread comment={comment} highlighted={false} onMessage={vi.fn()} />)
    expect(screen.getByLabelText('Edit reply')).toBeTruthy()
    expect(screen.getByLabelText('Delete reply')).toBeTruthy()
  })

  it('clicking delete reply shows confirmation and sends reply:delete message', () => {
    const onMessage = vi.fn()
    const comment = makeComment({
      id: 'test-1',
      replies: [
        { id: 'r1', content: 'A reply', created: { timestamp: '2025-01-01T01:00:00Z', author: 'bob' } },
      ],
    })
    render(<CommentThread comment={comment} highlighted={false} onMessage={onMessage} />)
    fireEvent.click(screen.getByLabelText('Delete reply'))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete reply' }))
    expect(onMessage).toHaveBeenCalledWith({ type: 'reply:delete', commentId: 'test-1', replyId: 'r1' })
  })

  it('clicking edit reply shows edit form and submits reply:edit message', () => {
    const onMessage = vi.fn()
    const comment = makeComment({
      id: 'test-1',
      replies: [
        { id: 'r1', content: 'Original reply', created: { timestamp: '2025-01-01T01:00:00Z', author: 'bob' } },
      ],
    })
    render(<CommentThread comment={comment} highlighted={false} onMessage={onMessage} />)
    fireEvent.click(screen.getByLabelText('Edit reply'))
    const textarea = screen.getByLabelText('Edit reply content') as HTMLTextAreaElement
    expect(textarea.value).toBe('Original reply')
    fireEvent.change(textarea, { target: { value: 'updated' } })
    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    expect(onMessage).toHaveBeenCalledWith({ type: 'reply:edit', commentId: 'test-1', replyId: 'r1', content: 'updated' })
  })

  it('hides action buttons and reply button while replying', () => {
    render(<CommentThread comment={makeComment()} highlighted={false} onMessage={vi.fn()} />)
    fireEvent.click(screen.getByText(/reply/i))
    expect(screen.queryByLabelText('Edit comment')).toBeNull()
    expect(screen.queryByLabelText('Resolve comment')).toBeNull()
  })

  it('edit form hides after save and original content view returns', () => {
    const onMessage = vi.fn()
    render(<CommentThread comment={makeComment({ content: 'Original' })} highlighted={false} onMessage={onMessage} />)
    fireEvent.click(screen.getByLabelText('Edit comment'))
    expect(screen.getByLabelText('Comment content')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Comment content'), { target: { value: 'Changed' } })
    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull()
    expect(screen.getByText('Original')).toBeTruthy()
  })

  it('shows Unarchive button instead of Archive for archived comments', () => {
    const comment = makeComment({ status: 'archived' })
    render(<CommentThread comment={comment} highlighted={false} onMessage={vi.fn()} />)
    expect(screen.getByLabelText('Unarchive comment')).toBeTruthy()
    expect(screen.queryByLabelText('Archive comment')).toBeNull()
  })

  it('shows an unrecognized type as comment', () => {
    render(<CommentThread comment={webviewCommentFromPayload({ type: 'nonsense' })} highlighted={false} onMessage={vi.fn()} />)
    expect(document.querySelector('.thread-type')?.textContent).toBe('comment')
    expect(screen.queryByText('nonsense')).toBeNull()
    expect(screen.getByLabelText('Go to comment in editor')).toBeTruthy()
  })

  it('offers Resolve for an unrecognized status', () => {
    render(<CommentThread comment={webviewCommentFromPayload({ status: 'nonsense' })} highlighted={false} onMessage={vi.fn()} />)
    expect(screen.getByLabelText('Resolve comment')).toBeTruthy()
    expect(document.querySelector('.thread-resolved-badge')).toBeNull()
  })
})
