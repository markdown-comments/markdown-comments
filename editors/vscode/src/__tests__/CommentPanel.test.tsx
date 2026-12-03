// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { render, screen, act, cleanup, fireEvent } from '@testing-library/react'
import { CommentPanel } from '../webview/CommentPanel'
import type { WebviewComment } from '../protocol/messages'
import { webviewCommentFromPayload } from './crafted-comment'

beforeAll(() => {
  if (typeof globalThis.CSS === 'undefined') {
    Object.defineProperty(globalThis, 'CSS', {
      value: { escape: (s: string) => s },
    })
  }
})

// jsdom does not implement scrollIntoView, so a scroll timer that fires while
// its comment is still rendered would throw without this stub.
const originalScrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  if (originalScrollIntoView) Object.defineProperty(Element.prototype, 'scrollIntoView', originalScrollIntoView)
  else Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
})

function makeComment(overrides: Partial<WebviewComment> = {}): WebviewComment {
  return {
    id: 'c-1',
    content: 'Test comment',
    status: 'open',
    created: { timestamp: '2025-01-01T00:00:00Z', author: 'alice' },
    replies: [],
    target: { exact: 'some text' },
    anchored: true,
    ...overrides,
  }
}

function mockVscode() {
  return { postMessage: vi.fn() }
}

function sendUpdate(comments: WebviewComment[], pendingTargetText?: string) {
  window.dispatchEvent(new MessageEvent('message', {
    data: { type: 'comments:update', comments, pendingTargetText },
  }))
}

function sendFocus(commentId: string) {
  window.dispatchEvent(new MessageEvent('message', {
    data: { type: 'comments:focus', commentId },
  }))
}

function sendFocusedUpdate(comments: WebviewComment[], focusCommentId: string) {
  window.dispatchEvent(new MessageEvent('message', {
    data: { type: 'comments:update', comments, focusCommentId },
  }))
}

describe('CommentPanel', () => {
  it('renders empty state when no comments', () => {
    render(<CommentPanel vscode={mockVscode()} />)
    expect(screen.getByText(/select text in the editor/i)).toBeTruthy()
  })

  it('renders comment count in heading', async () => {
    const vs = mockVscode()
    render(<CommentPanel vscode={vs} />)
    await act(() => sendUpdate([makeComment(), makeComment({ id: 'c-2' })]))
    expect(screen.getByText('Comments (2)')).toBeTruthy()
  })

  it('shows select-hint when no pending target and no comments', () => {
    render(<CommentPanel vscode={mockVscode()} />)
    expect(screen.getByText(/select text in the editor/i)).toBeTruthy()
  })

  it('shows create form with target text when pendingTargetText is set', async () => {
    const vs = mockVscode()
    render(<CommentPanel vscode={vs} />)
    await act(() => sendUpdate([], 'some selected text'))
    expect(screen.getByText(/new comment/i)).toBeTruthy()
    expect(screen.getByText(/"some selected text"/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /add comment/i })).toBeTruthy()
  })

  it('tells the extension when the create form is cancelled', async () => {
    const vs = mockVscode()
    render(<CommentPanel vscode={vs} />)
    await act(() => sendUpdate([], 'some selected text'))
    fireEvent.click(screen.getByRole('button', { name: /cancel/i }))
    expect(vs.postMessage).toHaveBeenCalledWith({ type: 'comment:cancel' })
    expect(screen.queryByText(/new comment/i)).toBeNull()
  })

  it('does not send a cancel when the create form is submitted', async () => {
    const vs = mockVscode()
    render(<CommentPanel vscode={vs} />)
    await act(() => sendUpdate([], 'some selected text'))
    fireEvent.change(screen.getByLabelText('Comment content'), { target: { value: 'A note' } })
    fireEvent.click(screen.getByRole('button', { name: /add comment/i }))
    expect(vs.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'comment:create', content: 'A note' }))
    expect(vs.postMessage).not.toHaveBeenCalledWith({ type: 'comment:cancel' })
  })

  it('groups comments: open first, then resolved section', async () => {
    const vs = mockVscode()
    render(<CommentPanel vscode={vs} />)
    const open = makeComment({ id: 'o1', content: 'Open one' })
    const resolved = makeComment({ id: 'r1', content: 'Resolved one', status: 'resolved' })
    await act(() => sendUpdate([open, resolved]))
    expect(screen.getByText('Resolved (1)')).toBeTruthy()
    const allText = document.body.textContent || ''
    expect(allText.indexOf('Open one')).toBeLessThan(allText.indexOf('Resolved (1)'))
  })

  it('shows unanchored banner for unanchored comments', async () => {
    const vs = mockVscode()
    render(<CommentPanel vscode={vs} />)
    await act(() => sendUpdate([makeComment({ id: 'u1', anchored: false })]))
    expect(screen.getByText(/unanchored/i)).toBeTruthy()
  })

  it('sends ready message on mount', () => {
    const vs = mockVscode()
    render(<CommentPanel vscode={vs} />)
    expect(vs.postMessage).toHaveBeenCalledWith({ type: 'ready' })
  })

  it('handles comments:update message', async () => {
    const vs = mockVscode()
    render(<CommentPanel vscode={vs} />)
    await act(() => sendUpdate([makeComment({ content: 'Updated content' })]))
    expect(screen.getByText('Updated content')).toBeTruthy()
  })

  it('filters out archived comments from main list but shows them in archived section', async () => {
    const vs = mockVscode()
    render(<CommentPanel vscode={vs} />)
    const archived = makeComment({ id: 'a1', content: 'Archived one', status: 'archived' })
    const visible = makeComment({ id: 'v1', content: 'Visible one' })
    await act(() => sendUpdate([archived, visible]))
    expect(screen.getByText('Visible one')).toBeTruthy()
    // Archived section should exist with the archived comment
    expect(screen.getByText(/archived \(1\)/i)).toBeTruthy()
  })

  it('archived section is collapsed by default and expands on click', async () => {
    const vs = mockVscode()
    render(<CommentPanel vscode={vs} />)
    const archived = makeComment({ id: 'a1', content: 'Archived one', status: 'archived' })
    await act(() => sendUpdate([archived]))
    // Content should be hidden by default
    expect(screen.queryByText('Archived one')).toBeNull()
    // Click to expand
    fireEvent.click(screen.getByText(/archived \(1\)/i))
    expect(screen.getByText('Archived one')).toBeTruthy()
  })

  it('filters out archived comments', async () => {
    const vs = mockVscode()
    render(<CommentPanel vscode={vs} />)
    const archived = makeComment({ id: 'a1', content: 'Archived one', status: 'archived' })
    const visible = makeComment({ id: 'v1', content: 'Visible one' })
    await act(() => sendUpdate([archived, visible]))
    expect(screen.queryByText('Archived one')).toBeNull()
    expect(screen.getByText('Visible one')).toBeTruthy()
    expect(screen.getByText('Comments (1)')).toBeTruthy()
  })

  it('highlights comment on comments:focus and scrolls into view', async () => {
    const vs = mockVscode()
    render(<CommentPanel vscode={vs} />)
    await act(() => sendUpdate([makeComment({ id: 'f-1', content: 'Focus me' })]))
    await act(() => {
      window.dispatchEvent(new MessageEvent('message', {
        data: { type: 'comments:focus', commentId: 'f-1' },
      }))
    })
    const el = document.querySelector('[data-comment-id="f-1"]')
    expect(el?.classList.contains('highlight')).toBe(true)
  })

  it('second comments:focus clears previous highlight timer', async () => {
    vi.useFakeTimers()
    const vs = mockVscode()
    render(<CommentPanel vscode={vs} />)
    await act(() => sendUpdate([
      makeComment({ id: 'f-1', content: 'First' }),
      makeComment({ id: 'f-2', content: 'Second' }),
    ]))
    await act(() => {
      window.dispatchEvent(new MessageEvent('message', {
        data: { type: 'comments:focus', commentId: 'f-1' },
      }))
    })
    act(() => { vi.advanceTimersByTime(3000) })
    await act(() => {
      window.dispatchEvent(new MessageEvent('message', {
        data: { type: 'comments:focus', commentId: 'f-2' },
      }))
    })
    expect(document.querySelector('[data-comment-id="f-2"]')?.classList.contains('highlight')).toBe(true)
    // Past the first focus's 4000 ms deadline, inside the second's.
    act(() => { vi.advanceTimersByTime(1500) })
    expect(document.querySelector('[data-comment-id="f-2"]')?.classList.contains('highlight')).toBe(true)
  })

  it('logs warning for unknown extension message', async () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const vs = mockVscode()
    render(<CommentPanel vscode={vs} />)
    await act(() => {
      window.dispatchEvent(new MessageEvent('message', {
        data: { type: 'bogus' },
      }))
    })
    expect(spy).toHaveBeenCalledWith('Unknown extension message:', { type: 'bogus' })
    spy.mockRestore()
  })

  it('highlight auto-clears after timeout', async () => {
    vi.useFakeTimers()
    const scrollMock = vi.fn()
    Element.prototype.scrollIntoView = scrollMock
    const vs = mockVscode()
    render(<CommentPanel vscode={vs} />)
    await act(() => sendUpdate([makeComment({ id: 'hl-1' })]))
    await act(() => {
      window.dispatchEvent(new MessageEvent('message', {
        data: { type: 'comments:focus', commentId: 'hl-1' },
      }))
    })
    act(() => { vi.advanceTimersByTime(50) }) // flush scrollIntoView setTimeout
    expect(document.querySelector('[data-comment-id="hl-1"]')?.classList.contains('highlight')).toBe(true)
    act(() => { vi.advanceTimersByTime(4000) })
    expect(document.querySelector('[data-comment-id="hl-1"]')?.classList.contains('highlight')).toBe(false)
    vi.useRealTimers()
  })

  it('runs no timer callback after it unmounts following comments:focus', async () => {
    vi.useFakeTimers()
    const { unmount } = render(<CommentPanel vscode={mockVscode()} />)
    await act(() => sendUpdate([makeComment({ id: 'u-1' })]))
    await act(() => sendFocus('u-1'))
    expect(vi.getTimerCount()).toBeGreaterThan(0)

    unmount()
    expect(vi.getTimerCount()).toBe(0)
    const query = vi.spyOn(document, 'querySelector')
    vi.runAllTimers()
    expect(query).not.toHaveBeenCalled()
  })

  it('runs no timer callback after it unmounts while retrying a focused scroll', async () => {
    vi.useFakeTimers()
    const { unmount } = render(<CommentPanel vscode={mockVscode()} />)
    await act(() => sendFocusedUpdate([makeComment({ id: 'r-1' })], 'not-rendered'))
    // The first frame finds nothing, so the retry loop schedules another attempt.
    act(() => { vi.advanceTimersByTime(250) })
    expect(vi.getTimerCount()).toBeGreaterThan(0)

    unmount()
    expect(vi.getTimerCount()).toBe(0)
    const query = vi.spyOn(document, 'querySelector')
    vi.runAllTimers()
    expect(query).not.toHaveBeenCalled()
  })

  it('scrolls only to the latest comment when a second comments:focus arrives first', async () => {
    vi.useFakeTimers()
    render(<CommentPanel vscode={mockVscode()} />)
    await act(() => sendUpdate([
      makeComment({ id: 'f-1', content: 'First' }),
      makeComment({ id: 'f-2', content: 'Second' }),
    ]))
    await act(() => sendFocus('f-1'))
    await act(() => sendFocus('f-2'))
    act(() => { vi.advanceTimersByTime(50) })

    const scroll = vi.mocked(Element.prototype.scrollIntoView)
    expect(scroll).toHaveBeenCalledTimes(1)
    expect(scroll.mock.contexts[0]).toBe(document.querySelector('[data-comment-id="f-2"]'))
  })

  it('runs no timer callback after it unmounts before the first scroll frame', async () => {
    vi.useFakeTimers()
    const { unmount } = render(<CommentPanel vscode={mockVscode()} />)
    await act(() => sendFocusedUpdate([makeComment({ id: 'r-1' })], 'not-rendered'))
    expect(vi.getTimerCount()).toBe(2)

    unmount()
    expect(vi.getTimerCount()).toBe(0)
    const query = vi.spyOn(document, 'querySelector')
    vi.runAllTimers()
    expect(query).not.toHaveBeenCalled()
  })

  it('scrolls only to a comments:focus that arrives before the comments:update scroll frame', async () => {
    vi.useFakeTimers()
    render(<CommentPanel vscode={mockVscode()} />)
    const comments = [makeComment({ id: 'f-1' }), makeComment({ id: 'f-2' })]
    await act(() => sendFocusedUpdate(comments, 'f-1'))
    await act(() => sendFocus('f-2'))
    act(() => { vi.advanceTimersByTime(100) })

    const scroll = vi.mocked(Element.prototype.scrollIntoView)
    expect(scroll).toHaveBeenCalledTimes(1)
    expect(scroll.mock.contexts[0]).toBe(document.querySelector('[data-comment-id="f-2"]'))
  })

  it('scrolls only to a comments:update focus that follows a comments:focus within 50 ms', async () => {
    vi.useFakeTimers()
    render(<CommentPanel vscode={mockVscode()} />)
    const comments = [makeComment({ id: 'f-1' }), makeComment({ id: 'f-2' })]
    await act(() => sendUpdate(comments))
    await act(() => sendFocus('f-1'))
    // Each real message is a structured clone with a new array, which the scroll effect needs to rerun.
    await act(() => sendFocusedUpdate([...comments], 'f-2'))
    act(() => { vi.advanceTimersByTime(100) })

    const scroll = vi.mocked(Element.prototype.scrollIntoView)
    expect(scroll).toHaveBeenCalledTimes(1)
    expect(scroll.mock.contexts[0]).toBe(document.querySelector('[data-comment-id="f-2"]'))
  })

  it('multiple updates replace state, not accumulate', async () => {
    const vs = mockVscode()
    render(<CommentPanel vscode={vs} />)
    await act(() => sendUpdate([makeComment({ id: 'a1' }), makeComment({ id: 'a2' })]))
    expect(screen.getByText('Comments (2)')).toBeTruthy()
    await act(() => sendUpdate([makeComment({ id: 'b1' })]))
    expect(screen.getByText('Comments (1)')).toBeTruthy()
  })

  it('unanchored comments appear in unanchored banner, not main list', async () => {
    const vs = mockVscode()
    render(<CommentPanel vscode={vs} />)
    await act(() => sendUpdate([
      makeComment({ id: 'anch-1', content: 'Anchored', anchored: true }),
      makeComment({ id: 'unanch-1', content: 'Floating', anchored: false }),
    ]))
    expect(screen.getByText('Comments (2)')).toBeTruthy()
    const banner = document.querySelector('.unanchored-banner')
    expect(banner).toBeTruthy()
    expect(banner?.querySelector('[data-comment-id="unanch-1"]')).toBeTruthy()
    expect(banner?.querySelector('[data-comment-id="anch-1"]')).toBeNull()
  })

  it('lists an anchored comment with an unrecognized status as open', async () => {
    const vs = mockVscode()
    render(<CommentPanel vscode={vs} />)
    const crafted = webviewCommentFromPayload({ id: 'odd-1', content: 'Odd status', status: 'nonsense' })
    expect(crafted.anchored).toBe(true)
    await act(() => sendUpdate([crafted, makeComment({ id: 'r1', content: 'Resolved one', status: 'resolved' })]))

    expect(screen.getByText('Odd status')).toBeTruthy()
    expect(screen.getByText('2 comments, 1 open, 1 resolved')).toBeTruthy()
    const allText = document.body.textContent || ''
    expect(allText.indexOf('Odd status')).toBeLessThan(allText.indexOf('Resolved (1)'))
  })
})
