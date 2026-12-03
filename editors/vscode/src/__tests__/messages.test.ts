// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect } from 'vitest'
import { isExtensionMessage, isWebviewMessage } from '../protocol/messages'

describe('isExtensionMessage', () => {
  it.each([
    { type: 'comments:update', comments: [], pendingTargetText: undefined },
    { type: 'comments:focus', commentId: 'c1' },
    { type: 'config:update', config: { showArchived: false } },
  ])('accepts valid ExtensionMessage { type: $type }', (msg) => {
    expect(isExtensionMessage(msg)).toBe(true)
  })

  it.each([
    null,
    undefined,
    42,
    'hello',
    {},
    { type: 'unknown' },
    { type: 123 },
  ])('rejects invalid value: %j', (val) => {
    expect(isExtensionMessage(val)).toBe(false)
  })

  it.each([
    'comment:create', 'comment:cancel', 'comment:reply', 'comment:resolve', 'comment:unresolve',
    'comment:archive', 'comment:delete', 'comment:edit', 'comment:navigate', 'ready',
  ])('rejects WebviewMessage type: %s', (type) => {
    expect(isExtensionMessage({ type })).toBe(false)
  })
})

describe('isWebviewMessage', () => {
  it.each([
    { type: 'comment:create', content: 'x', commentType: 'comment' },
    { type: 'comment:cancel' },
    { type: 'comment:reply', commentId: 'c1', content: 'x' },
    { type: 'comment:resolve', commentId: 'c1' },
    { type: 'comment:unresolve', commentId: 'c1' },
    { type: 'comment:archive', commentId: 'c1' },
    { type: 'comment:delete', commentId: 'c1' },
    { type: 'comment:edit', commentId: 'c1', content: 'x' },
    { type: 'comment:navigate', commentId: 'c1' },
    { type: 'reply:delete', commentId: 'c1', replyId: 'r1' },
    { type: 'reply:edit', commentId: 'c1', replyId: 'r1', content: 'x' },
    { type: 'ready' },
  ])('accepts valid WebviewMessage { type: $type }', (msg) => {
    expect(isWebviewMessage(msg)).toBe(true)
  })

  it.each([
    null,
    undefined,
    42,
    'hello',
    {},
    { type: 'unknown' },
    { type: 123 },
  ])('rejects invalid value: %j', (val) => {
    expect(isWebviewMessage(val)).toBe(false)
  })

  it.each([
    'comments:update', 'comments:focus', 'config:update',
  ])('rejects ExtensionMessage type: %s', (type) => {
    expect(isWebviewMessage({ type })).toBe(false)
  })
})
