// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { useState } from 'react'
import type { WebviewMessage } from '../protocol/messages'

interface CommentActionsProps {
  commentId: string
  status: string
  onAction: (msg: WebviewMessage) => void
  onEdit: () => void
}

export function CommentActions({ commentId, status, onAction, onEdit }: CommentActionsProps) {
  const [confirming, setConfirming] = useState<'delete' | 'archive' | null>(null)

  const isResolved = status === 'resolved'
  const isArchived = status === 'archived'

  const handleConfirm = (action: 'delete' | 'archive') => {
    onAction({ type: action === 'delete' ? 'comment:delete' : 'comment:archive', commentId })
    setConfirming(null)
  }

  if (confirming) {
    return (
      <div className="confirm-bar" role="alertdialog" aria-label={`Confirm ${confirming}`}>
        <span>{confirming === 'delete' ? 'Delete' : 'Archive'} this comment?</span>
        <button className="confirm-yes" autoFocus onClick={() => handleConfirm(confirming)} aria-label={`Confirm ${confirming}`}>Yes</button>
        <button onClick={() => setConfirming(null)} aria-label="Cancel">No</button>
      </div>
    )
  }

  return (
    <div className="comment-actions">
      <button className="action-btn" onClick={() => onAction({ type: isResolved ? 'comment:unresolve' : 'comment:resolve', commentId })} aria-label={isResolved ? 'Reopen comment' : 'Resolve comment'}>
        <span aria-hidden="true">{isResolved ? '↩' : '✓'}</span> {isResolved ? 'Reopen' : 'Resolve'}
      </button>
      <button className="action-btn" onClick={onEdit} aria-label="Edit comment">
        <span aria-hidden="true">✎</span> Edit
      </button>
      <button className="action-btn" onClick={() => isArchived ? onAction({ type: 'comment:unresolve', commentId }) : setConfirming('archive')} aria-label={isArchived ? 'Unarchive comment' : 'Archive comment'}>
        <span aria-hidden="true">📦</span> {isArchived ? 'Unarchive' : 'Archive'}
      </button>
      <button className="action-btn destructive" onClick={() => setConfirming('delete')} aria-label="Delete comment">
        <span aria-hidden="true">🗑</span> Delete
      </button>
    </div>
  )
}
