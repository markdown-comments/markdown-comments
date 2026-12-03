// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { parseComments, resolveTargets } from '@markdown-comments/core'
import type { ParsedComment, ResolvedTarget } from '@markdown-comments/core'
import { mapCommentsForWebview } from '../extension-utils'
import type { WebviewComment } from '../protocol/messages'

// The parser keeps `type` and `status` exactly as the file holds them, so parsing a payload
// is how a value the specification does not list reaches the editor, as it would from a file.
export function parsedFromPayload(fields: Record<string, unknown>): {
  document: string
  comments: ParsedComment[]
  resolved: Map<string, ResolvedTarget>
} {
  const data = {
    id: 'c-1',
    target: { exact: 'word' },
    content: 'Crafted comment',
    created: { timestamp: '2025-01-01T00:00:00Z', author: 'alice' },
    ...fields,
  }
  const document = `Some word here.\n\n<!-- comment ${JSON.stringify(data)} -->\n`
  const comments = parseComments(document)
  if (comments.length !== 1) throw new Error('payload did not parse')
  return { document, comments, resolved: resolveTargets(comments, document) }
}

export function webviewCommentFromPayload(fields: Record<string, unknown>): WebviewComment {
  const { comments, resolved } = parsedFromPayload(fields)
  const [comment] = mapCommentsForWebview(comments, resolved).comments
  if (!comment) throw new Error('payload did not map')
  return comment
}
