// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

export * from '@markdown-comments/core'

export interface PluginSettingsLike {
  get(key: string): unknown
  set(key: string, value: unknown): void
  onChange(key: string, callback: (key: string, value: unknown) => void): void
  setDefault?(defaults: Record<string, unknown>): void
}

/**
 * One block's contribution to a comment's DOM-level highlight range.
 *
 * For text blocks: `startOffset`/`endOffset` are DOM text offsets within
 * `blockEl` (computed by walking visible text via the same TreeWalker filter
 * as `getBlockText`/`wrapTextRange`). `isRendered` is `false`.
 *
 * For rendered blocks (mermaid/math/fences): `startOffset === endOffset === 0`
 * and `isRendered === true`. The renderer applies a whole-block highlight
 * instead of a text-range span.
 */
export interface BlockRange {
  blockEl: HTMLElement
  startOffset: number
  endOffset: number
  isRendered: boolean
}

/**
 * A comment's resolved location in the rendered DOM.
 *
 * `blocks` is a non-empty array of per-block ranges in document order.
 * Single-block comments produce `blocks: [oneRange]`. Cross-block comments
 * produce one `BlockRange` per covered top-level `[mdtype][cid]` block.
 */
export interface DOMResolvedTarget {
  commentId: string
  blocks: BlockRange[]
  confidence: 'exact' | 'disambiguated' | 'first-occurrence'
}
