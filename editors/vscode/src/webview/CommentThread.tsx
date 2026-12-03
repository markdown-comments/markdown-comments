// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { useState, useEffect } from 'react'
import { effectiveStatus, effectiveType } from '@markdown-comments/core'
import type { WebviewComment, WebviewMessage } from '../protocol/messages'
import { TYPE_ICONS, TYPE_COLORS } from '../shared/constants'
import { CommentActions } from './CommentActions'
import { CommentForm } from './CommentForm'

function formatTime(ts?: string): string {
  if (!ts) return ''
  try { return new Date(ts).toLocaleString() } catch { return ts }
}

interface CommentThreadProps {
  comment: WebviewComment
  highlighted: boolean
  onMessage: (msg: WebviewMessage) => void
}

export function CommentThread({ comment, highlighted, onMessage }: CommentThreadProps) {
  const [replying, setReplying] = useState(false)
  const [editing, setEditing] = useState(false)
  const [editingReplyId, setEditingReplyId] = useState<string | null>(null)
  const [editReplyContent, setEditReplyContent] = useState('')
  const [deletingReplyId, setDeletingReplyId] = useState<string | null>(null)

  const type = effectiveType(comment)
  const status = effectiveStatus(comment)
  const color = TYPE_COLORS[type] || TYPE_COLORS.comment
  const icon = TYPE_ICONS[type] || '💬'
  const isResolved = status === 'resolved'

  const handleNavigate = () => {
    onMessage({ type: 'comment:navigate', commentId: comment.id })
  }

  const handleAction = (msg: WebviewMessage) => {
    onMessage(msg)
    setReplying(false)
    setEditing(false)
  }

  useEffect(() => {
    if (!replying && !editing) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setReplying(false); setEditing(false) }
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [replying, editing])

  const className = `comment-thread${isResolved ? ' resolved' : ''}${highlighted ? ' highlight' : ''}`

  return (
    <div
      className={className}
      style={{ borderLeft: `3px solid ${color}` }}
      data-comment-id={comment.id}
    >
      <div className="thread-header">
        <span aria-hidden="true">{icon}</span>
        <span className="thread-type">{type}</span>
        {isResolved && <span className="thread-resolved-badge">resolved</span>}
        {comment.anchored && (
          <button className="action-btn navigate-btn" onClick={handleNavigate} aria-label={`Go to ${type} in editor`}>
            ↗ Go to
          </button>
        )}
      </div>
      <div className="thread-meta">
        {comment.created.author || 'unknown'} · {formatTime(comment.created.timestamp)}
      </div>
      {comment.target.exact && (
        <div className="thread-target">"{comment.target.exact}"</div>
      )}

      {editing ? (
        <CommentForm
          mode="edit"
          commentId={comment.id}
          initialContent={comment.content}
          initialType={type}
          initialReasoning={comment.reasoning}
          onSubmit={handleAction}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <>
          <div className="thread-content">{comment.content}</div>
          {comment.reasoning && (
            <div className="thread-reasoning"><em>Reasoning:</em> {comment.reasoning}</div>
          )}
        </>
      )}

      {comment.replies && comment.replies.length > 0 && (
        <div>
          <div className="thread-replies-heading">
            {comment.replies.length} {comment.replies.length === 1 ? 'reply' : 'replies'}
          </div>
          {comment.replies.map(r => (
            <div key={r.id} className="reply" style={{ borderLeft: `2px solid ${color}44` }}>
              <div className="reply-meta">
                <strong>{r.created.author || 'unknown'}</strong> · {formatTime(r.created.timestamp)}
              </div>
              {editingReplyId === r.id ? (
                <div className="reply-edit-form">
                  <textarea
                    aria-label="Edit reply content"
                    value={editReplyContent}
                    onChange={e => setEditReplyContent(e.target.value)}
                  />
                  <div className="reply-edit-actions">
                    <button onClick={() => { onMessage({ type: 'reply:edit', commentId: comment.id, replyId: r.id, content: editReplyContent }); setEditingReplyId(null) }}>Save</button>
                    <button onClick={() => setEditingReplyId(null)}>Cancel</button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="reply-content">{r.content}</div>
                  <div className="reply-actions">
                    <button className="action-btn" onClick={() => { setEditingReplyId(r.id); setEditReplyContent(r.content) }} aria-label="Edit reply">✎ Edit</button>
                    {deletingReplyId === r.id ? (
                      <span className="confirm-bar">
                        Delete this reply?{' '}
                        <button onClick={() => { onMessage({ type: 'reply:delete', commentId: comment.id, replyId: r.id }); setDeletingReplyId(null) }} aria-label="Confirm delete reply">Yes</button>{' '}
                        <button onClick={() => setDeletingReplyId(null)} aria-label="Cancel">No</button>
                      </span>
                    ) : (
                      <button className="action-btn destructive" onClick={() => setDeletingReplyId(r.id)} aria-label="Delete reply">🗑 Delete</button>
                    )}
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {!editing && !replying && (
        <>
          <CommentActions
            commentId={comment.id}
            status={status}
            onAction={handleAction}
            onEdit={() => setEditing(true)}
          />
          <button className="action-btn" style={{ marginTop: 4 }} onClick={() => setReplying(true)}>
            <span aria-hidden="true">💬</span> Reply
          </button>
        </>
      )}
      {replying && (
        <CommentForm
          mode="reply"
          commentId={comment.id}
          onSubmit={handleAction}
          onCancel={() => setReplying(false)}
        />
      )}
    </div>
  )
}
