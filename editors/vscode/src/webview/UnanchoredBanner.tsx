// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import type { WebviewComment, WebviewMessage } from '../protocol/messages'
import { CommentThread } from './CommentThread'

interface UnanchoredBannerProps {
  comments: WebviewComment[]
  highlightedId: string | null
  onMessage: (msg: WebviewMessage) => void
}

export function UnanchoredBanner({ comments, highlightedId, onMessage }: UnanchoredBannerProps) {
  if (comments.length === 0) return null

  return (
    <div className="unanchored-banner">
      <h4><span aria-hidden="true">⚠</span> Unanchored ({comments.length})</h4>
      <div className="unanchored-explanation">
        Target text not found in document. These comments may reference deleted or modified text.
      </div>
      {comments.map(c => (
        <CommentThread key={c.id} comment={c} highlighted={c.id === highlightedId} onMessage={onMessage} />
      ))}
    </div>
  )
}
