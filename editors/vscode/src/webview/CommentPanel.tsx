// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { Component, useState, useEffect, useCallback, useRef } from 'react'
import type { ReactNode } from 'react'
import { effectiveStatus } from '@markdown-comments/core'
import type { WebviewComment, WebviewMessage } from '../protocol/messages'
import { isExtensionMessage } from '../protocol/messages'
import { CommentThread } from './CommentThread'
import { CommentForm } from './CommentForm'
import { UnanchoredBanner } from './UnanchoredBanner'

// Error boundary
interface EBState { hasError: boolean }

class ErrorBoundary extends Component<{ children: ReactNode }, EBState> {
  state: EBState = { hasError: false }
  static getDerivedStateFromError(): EBState { return { hasError: true } }
  componentDidCatch(error: unknown, info: { componentStack?: string }) {
    console.error('CommentPanel error:', error, info?.componentStack)
  }
  render() {
    if (this.state.hasError) {
      return <div className="error-fallback">Something went wrong. Try reopening the panel.</div>
    }
    return this.props.children
  }
}

interface CommentPanelProps {
  vscode: { postMessage(msg: unknown): void }
}

export function CommentPanel({ vscode }: CommentPanelProps) {
  const [comments, setComments] = useState<WebviewComment[]>([])
  const [highlightedId, setHighlightedId] = useState<string | null>(null)
  const [pendingTargetText, setPendingTargetText] = useState<string | undefined>(undefined)
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const scrollFrame = useRef<number | undefined>(undefined)
  const pendingScrollId = useRef<string | null>(null)

  const [showArchived, setShowArchived] = useState(false)

  const postMessage = useCallback((msg: WebviewMessage) => {
    vscode.postMessage(msg)
  }, [vscode])

  // Only the latest focus request scrolls, and nothing scrolls after unmount.
  const cancelScroll = useCallback(() => {
    if (scrollTimer.current) clearTimeout(scrollTimer.current)
    if (scrollFrame.current !== undefined) cancelAnimationFrame(scrollFrame.current)
    scrollTimer.current = undefined
    scrollFrame.current = undefined
  }, [])

  useEffect(() => () => {
    if (highlightTimer.current) clearTimeout(highlightTimer.current)
    cancelScroll()
  }, [cancelScroll])

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      const msg = event.data
      if (!isExtensionMessage(msg)) {
        console.warn('Unknown extension message:', msg)
        return
      }

      switch (msg.type) {
        case 'comments:update':
          setComments(msg.comments)
          setPendingTargetText(msg.pendingTargetText)
          if (msg.focusCommentId) {
            const focusId = msg.focusCommentId
            if (highlightTimer.current) clearTimeout(highlightTimer.current)
            setHighlightedId(focusId)
            pendingScrollId.current = focusId
            highlightTimer.current = setTimeout(() => setHighlightedId(null), 7000)
          }
          break
        case 'config:update':
          setShowArchived(msg.config.showArchived)
          break
        case 'comments:focus': {
          if (highlightTimer.current) clearTimeout(highlightTimer.current)
          cancelScroll()
          setHighlightedId(msg.commentId)
          scrollTimer.current = setTimeout(() => {
            scrollTimer.current = undefined
            document.querySelector(`[data-comment-id="${CSS.escape(msg.commentId)}"]`)
              ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
          }, 50)
          highlightTimer.current = setTimeout(() => setHighlightedId(null), 4000)
          break
        }
      }
    }
    window.addEventListener('message', handler)
    vscode.postMessage({ type: 'ready' })
    return () => window.removeEventListener('message', handler)
  }, [vscode, cancelScroll])

  // Scroll to pending comment after React renders the updated comment list
  useEffect(() => {
    if (pendingScrollId.current && comments.length > 0) {
      const id = pendingScrollId.current
      pendingScrollId.current = null
      cancelScroll()
      // Retry scroll — on first panel open, the container may not be sized yet
      let attempts = 0
      const tryScroll = () => {
        scrollFrame.current = undefined
        scrollTimer.current = undefined
        const el = document.querySelector(`[data-comment-id="${CSS.escape(id)}"]`)
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        } else if (attempts < 10) {
          attempts++
          scrollTimer.current = setTimeout(tryScroll, 100)
        }
      }
      scrollFrame.current = requestAnimationFrame(tryScroll)
    }
  }, [comments, cancelScroll])

  const visible = comments.filter(c => effectiveStatus(c) !== 'archived')
  const archived = comments.filter(c => effectiveStatus(c) === 'archived')
  const anchored = visible.filter(c => c.anchored)
  const unanchored = visible.filter(c => !c.anchored)
  const open = anchored.filter(c => effectiveStatus(c) === 'open')
  const resolved = anchored.filter(c => effectiveStatus(c) === 'resolved')

  return (
    <ErrorBoundary>
      <div className="comment-panel">
        <h3>Comments ({visible.length})</h3>
        <div aria-live="polite" className="sr-only">{visible.length} comments, {open.length} open, {resolved.length} resolved</div>

        {pendingTargetText ? (
          <div className="new-comment-card">
            <h4 className="new-comment-heading">✏️ New Comment</h4>
            <div className="thread-target">"{pendingTargetText.length > 80 ? pendingTargetText.substring(0, 80) + '…' : pendingTargetText}"</div>
            <CommentForm mode="create" onSubmit={(msg) => { postMessage(msg); setPendingTargetText(undefined) }} onCancel={() => { postMessage({ type: 'comment:cancel' }); setPendingTargetText(undefined) }} />
          </div>
        ) : null}

        {visible.length === 0 && archived.length === 0 ? (
          <p className="select-hint">Select text in the editor and press <kbd>Cmd+Alt+C</kbd> to add a comment.</p>
        ) : (
          <>
            {open.map(c => (
              <CommentThread key={c.id} comment={c} highlighted={c.id === highlightedId} onMessage={postMessage} />
            ))}
            {resolved.length > 0 && (
              <>
                <h4 className="section-heading">Resolved ({resolved.length})</h4>
                {resolved.map(c => (
                  <CommentThread key={c.id} comment={c} highlighted={c.id === highlightedId} onMessage={postMessage} />
                ))}
              </>
            )}
            <UnanchoredBanner comments={unanchored} highlightedId={highlightedId} onMessage={postMessage} />
            {archived.length > 0 && (
              <>
                <h4 className="section-heading archived-toggle" onClick={() => setShowArchived(!showArchived)} style={{ cursor: 'pointer' }}>
                  {showArchived ? '▾' : '▸'} Archived ({archived.length})
                </h4>
                {showArchived && archived.map(c => (
                  <CommentThread key={c.id} comment={c} highlighted={c.id === highlightedId} onMessage={postMessage} />
                ))}
              </>
            )}
          </>
        )}
      </div>
    </ErrorBoundary>
  )
}
