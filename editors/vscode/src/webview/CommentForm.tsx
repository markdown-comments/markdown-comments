// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { useState } from 'react'
import type { WebviewMessage } from '../protocol/messages'
import { TYPE_ICONS } from '../shared/constants'

const TYPES = Object.keys(TYPE_ICONS)

interface CommentFormProps {
  mode: 'create' | 'reply' | 'edit'
  commentId?: string
  initialContent?: string
  initialType?: string
  initialReasoning?: string
  onSubmit: (msg: WebviewMessage) => void
  onCancel?: () => void
}

export function CommentForm({ mode, commentId, initialContent = '', initialType = 'comment', initialReasoning = '', onSubmit, onCancel }: CommentFormProps) {
  const [content, setContent] = useState(initialContent)
  const [commentType, setCommentType] = useState(initialType)
  const [reasoning, setReasoning] = useState(initialReasoning)

  const handleSubmit = () => {
    const trimmed = content.trim()
    if (!trimmed) return

    if (mode === 'create') {
      onSubmit({ type: 'comment:create', content: trimmed, commentType, reasoning: reasoning.trim() || undefined })
    } else if (mode === 'reply' && commentId) {
      onSubmit({ type: 'comment:reply', commentId, content: trimmed })
    } else if (mode === 'edit' && commentId) {
      onSubmit({ type: 'comment:edit', commentId, content: trimmed, commentType, reasoning: reasoning.trim() || undefined })
    }
  }

  const showTypeSelector = mode === 'create' || mode === 'edit'
  const showReasoning = mode !== 'reply'

  return (
    <div className="comment-form">
      {showTypeSelector && (
        <select aria-label="Comment type" value={commentType} onChange={e => setCommentType(e.target.value)}>
          {TYPES.map(t => (
            <option key={t} value={t}>{TYPE_ICONS[t]} {t}</option>
          ))}
        </select>
      )}
      <textarea
        aria-label={mode === 'reply' ? 'Reply content' : 'Comment content'}
        placeholder={mode === 'reply' ? 'Write a reply…' : 'Write a comment…'}
        autoFocus={mode === 'create'}
        value={content}
        onChange={e => setContent(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleSubmit() }}
      />
      {showReasoning && (
        <textarea
          aria-label="Reasoning"
          placeholder="Reasoning (optional)"
          value={reasoning}
          onChange={e => setReasoning(e.target.value)}
          style={{ minHeight: 40 }}
        />
      )}
      <div className="form-row">
        <button className="submit-btn" disabled={!content.trim()} onClick={handleSubmit}>
          {mode === 'edit' ? 'Save' : mode === 'reply' ? 'Reply' : 'Add Comment'}
        </button>
        {onCancel && <button className="cancel-btn" onClick={onCancel}>Cancel</button>}
      </div>
    </div>
  )
}
