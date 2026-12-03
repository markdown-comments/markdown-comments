// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi, beforeEach } from 'vitest'

const { markdownStrings } = vi.hoisted(() => ({ markdownStrings: [] as { value: string }[] }))

vi.mock('vscode', () => ({
  MarkdownString: class {
    value = ''
    isTrusted: unknown = false
    supportHtml = false
    constructor() { markdownStrings.push(this) }
    appendMarkdown(text: string) { this.value += text; return this }
    appendCodeblock(text: string) { this.value += `\n${text}\n`; return this }
  },
  Range: class { constructor(readonly start: unknown, readonly end: unknown) {} },
  Hover: class { constructor(readonly contents: unknown, readonly range: unknown) {} },
}))

import type { Position, TextDocument } from 'vscode'
import { CommentHoverProvider } from '../editor/hover-provider'
import { parsedFromPayload } from './crafted-comment'

function hoverText(fields: Record<string, unknown>): string {
  const { document, comments, resolved } = parsedFromPayload(fields)
  const provider = new CommentHoverProvider()
  provider.updateData(comments, resolved, true)

  const offset = document.indexOf('word')
  const textDocument = { offsetAt: () => offset, positionAt: (o: number) => o }
  const hover = provider.provideHover(textDocument as unknown as TextDocument, {} as Position)
  expect(hover).toBeDefined()
  const text = markdownStrings[markdownStrings.length - 1]?.value
  if (text === undefined) throw new Error('no hover markdown was built')
  return text
}

describe('CommentHoverProvider', () => {
  beforeEach(() => { markdownStrings.length = 0 })

  it('shows a comment with an unrecognized type and status as an open comment', () => {
    const text = hoverText({ type: 'nonsense', status: 'nonsense' })
    expect(text).toContain('**comment**')
    expect(text).toContain('_open_')
    expect(text).not.toContain('nonsense')
    expect(text).toContain('[Resolve]')
  })

  it('shows a listed type and status unchanged', () => {
    const text = hoverText({ type: 'issue', status: 'resolved' })
    expect(text).toContain('**issue**')
    expect(text).toContain('_resolved_')
    expect(text).toContain('[Unresolve]')
  })
})
