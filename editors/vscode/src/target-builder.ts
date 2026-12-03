// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import type { TargetData } from '@markdown-comments/core'

/** Maximum characters for prefix/suffix context (spec §2.3 SHOULD limit). */
export const MAX_CONTEXT_CHARS = 50

/**
 * Extract context text before or after a selection, with word-boundary trimming.
 * When the extracted text exceeds maxLen, it is truncated and trimmed at the
 * nearest word boundary (first space for prefix, last space for suffix).
 * If no space exists, the truncated text is kept as-is.
 *
 * @param source - full document text
 * @param from - start offset of the context region
 * @param to - end offset of the context region
 * @param maxLen - maximum characters to return
 * @param direction - 'prefix' trims leading partial word, 'suffix' trims trailing
 * @returns the extracted context string, possibly empty
 */
export function extractContext(
  source: string,
  from: number,
  to: number,
  maxLen: number,
  direction: 'prefix' | 'suffix',
): string {
  if (from >= to) return ''
  let text: string
  if (direction === 'prefix') {
    const start = Math.max(from, to - maxLen)
    text = source.slice(start, to)
    if (start > from) {
      const spaceIdx = text.indexOf(' ')
      if (spaceIdx !== -1) text = text.slice(spaceIdx + 1)
    }
  } else {
    const end = Math.min(to, from + maxLen)
    text = source.slice(from, end)
    if (end < to) {
      const spaceIdx = text.lastIndexOf(' ')
      if (spaceIdx !== -1) text = text.slice(0, spaceIdx)
    }
  }
  return text
}

/**
 * Convert a text selection into a Target with exact, prefix, and suffix.
 *
 * - exact: the selected text, truncated at the first blank line (\n\n) if the
 *   selection spans multiple blocks
 * - prefix: up to MAX_CONTEXT_CHARS chars before the selection, word-boundary
 *   trimmed. If shorter than MAX_CONTEXT_CHARS, the nearest preceding Markdown
 *   heading is prepended for disambiguation.
 * - suffix: up to MAX_CONTEXT_CHARS chars after the (possibly truncated) exact
 *   text, word-boundary trimmed.
 *
 * @param text - full document text
 * @param startOffset - start of selection (inclusive)
 * @param endOffset - end of selection (exclusive)
 * @returns TargetData with exact, prefix, and suffix
 * @throws RangeError if offsets are invalid
 */
export function buildTarget(text: string, startOffset: number, endOffset: number): TargetData {
  if (startOffset < 0 || endOffset < 0 || startOffset >= endOffset || endOffset > text.length) {
    throw new RangeError(`Invalid offsets: ${startOffset}..${endOffset} (text length: ${text.length})`)
  }

  let exact = text.substring(startOffset, endOffset)
  if (exact.includes('\n\n')) exact = exact.split('\n\n')[0]

  const effectiveEnd = startOffset + exact.length

  let prefix = extractContext(text, 0, startOffset, MAX_CONTEXT_CHARS, 'prefix')

  if (prefix.length < MAX_CONTEXT_CHARS) {
    const textBefore = text.substring(0, startOffset)
    const headingMatch = textBefore.match(/^(#{1,6} .*)$/mg)
    if (headingMatch) {
      const nearestHeading = headingMatch[headingMatch.length - 1]
      const headingIdx = textBefore.lastIndexOf(nearestHeading)
      const withHeading = textBefore.substring(headingIdx)
      if (withHeading.length <= MAX_CONTEXT_CHARS) {
        prefix = withHeading
      } else {
        const candidate = withHeading.slice(-MAX_CONTEXT_CHARS)
        const spaceIdx = candidate.indexOf(' ')
        prefix = spaceIdx !== -1 ? candidate.slice(spaceIdx + 1) : candidate
      }
    }
  }

  const suffix = extractContext(text, effectiveEnd, text.length, MAX_CONTEXT_CHARS, 'suffix')

  return { exact, prefix, suffix }
}
