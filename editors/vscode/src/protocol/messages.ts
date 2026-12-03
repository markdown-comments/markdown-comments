// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// Extension ↔ Webview typed message protocol (single source of truth)

export interface WebviewComment {
  id: string
  type?: 'comment' | 'suggestion' | 'question' | 'issue' | 'praise'
  content: string
  reasoning?: string
  status?: 'open' | 'resolved' | 'archived'
  created: { timestamp: string; author?: string }
  replies?: { id: string; content: string; created: { timestamp: string; author?: string } }[]
  target: { exact: string; prefix?: string; suffix?: string }
  anchored: boolean
}

// Extension → Webview
export type ExtensionMessage =
  | { type: 'comments:update'; comments: WebviewComment[]; pendingTargetText?: string; focusCommentId?: string }
  | { type: 'comments:focus'; commentId: string }
  | { type: 'config:update'; config: { showArchived: boolean } }

// Webview → Extension
export type WebviewMessage =
  | { type: 'comment:create'; content: string; commentType: string; reasoning?: string }
  | { type: 'comment:cancel' }
  | { type: 'comment:reply'; commentId: string; content: string }
  | { type: 'comment:resolve'; commentId: string }
  | { type: 'comment:unresolve'; commentId: string }
  | { type: 'comment:archive'; commentId: string }
  | { type: 'comment:delete'; commentId: string }
  | { type: 'comment:edit'; commentId: string; content: string; commentType?: string; reasoning?: string }
  | { type: 'comment:navigate'; commentId: string }
  | { type: 'reply:delete'; commentId: string; replyId: string }
  | { type: 'reply:edit'; commentId: string; replyId: string; content: string }
  | { type: 'ready' }

const EXTENSION_TYPES = new Set(['comments:update', 'comments:focus', 'config:update'])
const WEBVIEW_TYPES = new Set([
  'comment:create', 'comment:cancel', 'comment:reply', 'comment:resolve', 'comment:unresolve',
  'comment:archive', 'comment:delete', 'comment:edit', 'comment:navigate', 'ready',
  'reply:delete', 'reply:edit',
])

export function isExtensionMessage(msg: unknown): msg is ExtensionMessage {
  if (typeof msg !== 'object' || msg === null || !('type' in msg)) return false
  const { type } = msg as Record<string, unknown>
  return typeof type === 'string' && EXTENSION_TYPES.has(type)
}

export function isWebviewMessage(msg: unknown): msg is WebviewMessage {
  if (typeof msg !== 'object' || msg === null || !('type' in msg)) return false
  const { type } = msg as Record<string, unknown>
  return typeof type === 'string' && WEBVIEW_TYPES.has(type)
}
