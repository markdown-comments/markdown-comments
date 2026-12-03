// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { CommentForm } from '../webview/CommentForm'

afterEach(cleanup)

describe('CommentForm', () => {
  it('renders type selector in create mode', () => {
    render(<CommentForm mode="create" onSubmit={vi.fn()} />)
    expect(screen.getByLabelText('Comment type')).toBeTruthy()
  })

  it('does NOT render type selector in reply mode', () => {
    render(<CommentForm mode="reply" commentId="c1" onSubmit={vi.fn()} />)
    expect(screen.queryByLabelText('Comment type')).toBeNull()
  })

  it('renders type selector in edit mode (was previously hidden)', () => {
    render(<CommentForm mode="edit" commentId="c1" onSubmit={vi.fn()} />)
    // The type selector is shown in edit mode
    expect(screen.getByLabelText('Comment type')).toBeTruthy()
  })

  it('renders type selector in edit mode', () => {
    render(<CommentForm mode="edit" commentId="c1" initialType="suggestion" onSubmit={vi.fn()} />)
    const select = screen.getByLabelText('Comment type') as HTMLSelectElement
    expect(select.value).toBe('suggestion')
  })

  it('edit mode includes commentType in submitted message', () => {
    const onSubmit = vi.fn()
    render(<CommentForm mode="edit" commentId="c1" initialType="comment" initialContent="text" onSubmit={onSubmit} />)
    fireEvent.change(screen.getByLabelText('Comment type'), { target: { value: 'issue' } })
    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    expect(onSubmit).toHaveBeenCalledWith({
      type: 'comment:edit',
      commentId: 'c1',
      content: 'text',
      commentType: 'issue',
      reasoning: undefined,
    })
  })

  it('renders reasoning field in create mode', () => {
    render(<CommentForm mode="create" onSubmit={vi.fn()} />)
    expect(screen.getByLabelText('Reasoning')).toBeTruthy()
  })

  it('does NOT render reasoning field in reply mode', () => {
    render(<CommentForm mode="reply" commentId="c1" onSubmit={vi.fn()} />)
    expect(screen.queryByLabelText('Reasoning')).toBeNull()
  })

  it('renders reasoning field in edit mode', () => {
    render(<CommentForm mode="edit" commentId="c1" onSubmit={vi.fn()} />)
    expect(screen.getByLabelText('Reasoning')).toBeTruthy()
  })

  it('submit button is disabled when content is empty', () => {
    render(<CommentForm mode="create" onSubmit={vi.fn()} />)
    expect((screen.getByRole('button', { name: /add comment/i }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('submit button is enabled when content is entered', () => {
    render(<CommentForm mode="create" onSubmit={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Comment content'), { target: { value: 'hello' } })
    expect((screen.getByRole('button', { name: /add comment/i }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('submits comment:create message with correct shape', () => {
    const onSubmit = vi.fn()
    render(<CommentForm mode="create" onSubmit={onSubmit} />)
    fireEvent.change(screen.getByLabelText('Comment content'), { target: { value: 'my comment' } })
    fireEvent.change(screen.getByLabelText('Reasoning'), { target: { value: 'my reason' } })
    fireEvent.click(screen.getByRole('button', { name: /add comment/i }))
    expect(onSubmit).toHaveBeenCalledWith({
      type: 'comment:create',
      content: 'my comment',
      commentType: 'comment',
      reasoning: 'my reason',
    })
  })

  it('submits comment:reply message with commentId', () => {
    const onSubmit = vi.fn()
    render(<CommentForm mode="reply" commentId="c1" onSubmit={onSubmit} />)
    fireEvent.change(screen.getByLabelText('Reply content'), { target: { value: 'my reply' } })
    fireEvent.click(screen.getByRole('button', { name: /reply/i }))
    expect(onSubmit).toHaveBeenCalledWith({
      type: 'comment:reply',
      commentId: 'c1',
      content: 'my reply',
    })
  })

  it('submits comment:edit message with commentId and content', () => {
    const onSubmit = vi.fn()
    render(<CommentForm mode="edit" commentId="c1" initialContent="old" onSubmit={onSubmit} />)
    fireEvent.change(screen.getByLabelText('Comment content'), { target: { value: 'new' } })
    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    expect(onSubmit).toHaveBeenCalledWith({
      type: 'comment:edit',
      commentId: 'c1',
      content: 'new',
      commentType: 'comment',
      reasoning: undefined,
    })
  })

  it('does not submit when content is only whitespace', () => {
    const onSubmit = vi.fn()
    render(<CommentForm mode="create" onSubmit={onSubmit} />)
    fireEvent.change(screen.getByLabelText('Comment content'), { target: { value: '   ' } })
    fireEvent.click(screen.getByRole('button', { name: /add comment/i }))
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('shows cancel button when onCancel is provided', () => {
    render(<CommentForm mode="create" onSubmit={vi.fn()} onCancel={vi.fn()} />)
    expect(screen.getByRole('button', { name: /cancel/i })).toBeTruthy()
  })

  it('calls onCancel when cancel button clicked', () => {
    const onCancel = vi.fn()
    render(<CommentForm mode="create" onSubmit={vi.fn()} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: /cancel/i }))
    expect(onCancel).toHaveBeenCalledOnce()
  })

  it('pre-fills content in edit mode', () => {
    render(<CommentForm mode="edit" commentId="c1" initialContent="prefilled" onSubmit={vi.fn()} />)
    expect((screen.getByLabelText('Comment content') as HTMLTextAreaElement).value).toBe('prefilled')
  })

  it('Cmd+Enter submits the form', () => {
    const onSubmit = vi.fn()
    render(<CommentForm mode="create" onSubmit={onSubmit} />)
    const textarea = screen.getByLabelText('Comment content')
    fireEvent.change(textarea, { target: { value: 'cmd enter' } })
    fireEvent.keyDown(textarea, { key: 'Enter', metaKey: true })
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ type: 'comment:create', content: 'cmd enter' }))
  })

  it('Ctrl+Enter submits the form', () => {
    const onSubmit = vi.fn()
    render(<CommentForm mode="create" onSubmit={onSubmit} />)
    const textarea = screen.getByLabelText('Comment content')
    fireEvent.change(textarea, { target: { value: 'ctrl enter' } })
    fireEvent.keyDown(textarea, { key: 'Enter', ctrlKey: true })
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ type: 'comment:create', content: 'ctrl enter' }))
  })

  it('edit mode submits via Cmd+Enter with correct shape', () => {
    const onSubmit = vi.fn()
    render(<CommentForm mode="edit" commentId="e1" initialContent="old" onSubmit={onSubmit} />)
    const textarea = screen.getByLabelText('Comment content')
    fireEvent.change(textarea, { target: { value: 'new content' } })
    fireEvent.keyDown(textarea, { key: 'Enter', metaKey: true })
    expect(onSubmit).toHaveBeenCalledWith({ type: 'comment:edit', commentId: 'e1', content: 'new content', commentType: 'comment', reasoning: undefined })
  })

  it('changing comment type changes payload', () => {
    const onSubmit = vi.fn()
    render(<CommentForm mode="create" onSubmit={onSubmit} />)
    fireEvent.change(screen.getByLabelText('Comment type'), { target: { value: 'suggestion' } })
    fireEvent.change(screen.getByLabelText('Comment content'), { target: { value: 'try this' } })
    fireEvent.click(screen.getByRole('button', { name: /add comment/i }))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ commentType: 'suggestion' }))
  })

  it('edit with reasoning round-trip', () => {
    const onSubmit = vi.fn()
    render(<CommentForm mode="edit" commentId="c1" initialContent="old" initialReasoning="old reason" onSubmit={onSubmit} />)
    fireEvent.change(screen.getByLabelText('Comment content'), { target: { value: 'new' } })
    fireEvent.change(screen.getByLabelText('Reasoning'), { target: { value: 'new reason' } })
    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    expect(onSubmit).toHaveBeenCalledWith({ type: 'comment:edit', commentId: 'c1', content: 'new', commentType: 'comment', reasoning: 'new reason' })
  })

  it('reply mode does not include reasoning', () => {
    const onSubmit = vi.fn()
    render(<CommentForm mode="reply" commentId="c1" onSubmit={onSubmit} />)
    fireEvent.change(screen.getByLabelText('Reply content'), { target: { value: 'a reply' } })
    fireEvent.click(screen.getByRole('button', { name: /reply/i }))
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('reasoning')
  })
})
