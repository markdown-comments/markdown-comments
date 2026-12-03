// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { getFencedCodeRanges } from '@markdown-comments/core'

/** Scan forward from `pos` to find the next line and its end offset. */
function scanLine(text: string, pos: number): { line: string; end: number } {
  const nextEnd = text.indexOf('\n', pos)
  const end = nextEnd === -1 ? text.length : nextEnd
  return { line: text.substring(pos, end), end }
}

/** Test whether a line starts a block-level element (heading, fence, or list item). */
function isBlockLevelStart(line: string): boolean {
  return /^#{1,6} /.test(line)
    || /^ {0,3}(`{3,}|~{3,})/.test(line)
    || /^(\s*[-*+]|\s*\d+[.)]) /.test(line)
}

/**
 * Find the end of the block element containing the given character offset.
 * Returns the offset suitable for passing to addComment's afterBlockOffset parameter.
 *
 * Handles: paragraphs, ATX headings, setext headings, fenced code blocks
 * (with up to 3 spaces indent), list items (-, *, +, digit., digit)),
 * blockquotes, GFM tables, and HTML comment blocks.
 */
export function findBlockEnd(text: string, offset: number): number {
  // Note: assumes LF line endings. VS Code normalizes to LF in its text model.
  if (text.length === 0) return 0
  if (offset >= text.length) return text.length

  // Check if inside a fenced code block using core's fence detector
  const fencedRanges = getFencedCodeRanges(text)
  for (const [fStart, fEnd] of fencedRanges) {
    if (offset >= fStart && offset < fEnd) {
      return fEnd
    }
  }

  // Find the line containing offset
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1
  const lineEnd = text.indexOf('\n', offset)
  const currentLineEnd = lineEnd === -1 ? text.length : lineEnd
  const line = text.substring(lineStart, currentLineEnd)

  // Inside an HTML comment block?
  const commentStart = text.lastIndexOf('<!--', offset)
  if (commentStart !== -1) {
    const commentEnd = text.indexOf('-->', commentStart)
    if (commentEnd !== -1 && commentStart <= offset && offset <= commentEnd + 2) {
      return Math.min(commentEnd + 3, text.length)
    }
  }

  // Fenced code block opening line (with up to 3 spaces indent)
  const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})/)
  if (fenceMatch) {
    const fence = fenceMatch[1]
    const closingChar = fence[0]
    const fenceLen = fence.length
    const closingRegex = new RegExp(`^ {0,3}${closingChar === '`' ? '`' : '~'}{${fenceLen},}\\s*$`)
    let pos = currentLineEnd + 1
    while (pos < text.length) {
      const { line: nextLine, end } = scanLine(text, pos)
      if (closingRegex.test(nextLine)) {
        return end
      }
      pos = end + 1
    }
    return text.length
  }

  // ATX Heading (# prefix)
  if (/^#{1,6} /.test(line)) {
    return currentLineEnd
  }

  // Setext heading: check if NEXT line is === or ---
  const nextLineStart = currentLineEnd + 1
  if (nextLineStart < text.length) {
    const { line: nextLine, end: nextEnd } = scanLine(text, nextLineStart)
    if (/^={1,}\s*$/.test(nextLine) || /^-{1,}\s*$/.test(nextLine)) {
      return nextEnd
    }
  }

  // Blockquote (> prefix)
  if (/^>/.test(line)) {
    let pos = currentLineEnd + 1
    let lastEnd = currentLineEnd
    while (pos < text.length) {
      const { line: nextLine, end } = scanLine(text, pos)
      if (/^>/.test(nextLine) || (nextLine !== '' && !isBlockLevelStart(nextLine))) {
        lastEnd = end
        pos = end + 1
        continue
      }
      break
    }
    return lastEnd
  }

  // List item (-, *, +, digit., digit))
  if (/^(\s*[-*+]|\s*\d+[.)]) /.test(line)) {
    let pos = currentLineEnd + 1
    let lastContentEnd = currentLineEnd
    while (pos < text.length) {
      const { line: nextLine, end } = scanLine(text, pos)
      if (nextLine === '') {
        // Blank line — peek ahead for indented continuation
        const afterBlank = end + 1
        if (afterBlank < text.length) {
          const { line: peekLine } = scanLine(text, afterBlank)
          if (/^\s+\S/.test(peekLine)) {
            pos = end + 1
            continue
          }
        }
        return lastContentEnd
      }
      if (/^\s+/.test(nextLine)) {
        lastContentEnd = end
        pos = end + 1
        continue
      }
      return lastContentEnd
    }
    return text.length
  }

  // GFM Table: current line has | AND next line is a separator row
  if (line.includes('|') && nextLineStart < text.length) {
    const { line: sepLine, end: sepEnd } = scanLine(text, nextLineStart)
    if (/^\|?[\s\-:|]+\|[\s\-:|]+\|?$/.test(sepLine)) {
      let lastEnd = sepEnd
      let pos = lastEnd + 1
      while (pos < text.length) {
        const { line: nextLine, end } = scanLine(text, pos)
        if (nextLine.includes('|')) {
          lastEnd = end
          pos = end + 1
          continue
        }
        break
      }
      return lastEnd
    }
  }

  // Paragraph (default): scan forward until blank line or end
  let pos = currentLineEnd + 1
  let lastContentEnd = currentLineEnd
  while (pos < text.length) {
    const { line: nextLine, end } = scanLine(text, pos)
    if (nextLine === '') {
      return lastContentEnd
    }
    lastContentEnd = end
    pos = end + 1
  }
  return lastContentEnd
}
