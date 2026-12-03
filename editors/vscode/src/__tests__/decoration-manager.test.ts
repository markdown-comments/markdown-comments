// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockCreateDecorationType } = vi.hoisted(() => ({
  mockCreateDecorationType: vi.fn(() => ({ dispose: vi.fn() })),
}))

vi.mock('vscode', () => ({
  window: { createTextEditorDecorationType: mockCreateDecorationType },
  Uri: { joinPath: vi.fn((...args: unknown[]) => args.join('/')) },
  OverviewRulerLane: { Right: 2 },
  Range: class { constructor(readonly start: unknown, readonly end: unknown) {} },
}))

import type { TextEditor } from 'vscode'
import { DecorationManager } from '../editor/decoration-manager'
import { parsedFromPayload } from './crafted-comment'

const COMMENT_BACKGROUND = 'rgba(66, 165, 245, 0.15)'
const COMMENT_RESOLVED_BACKGROUND = 'rgba(66, 165, 245, 0.06)'

/** The decoration type created with the given background colour. */
function decorationTypeWithBackground(background: string): unknown {
  const index = mockCreateDecorationType.mock.calls.findIndex((args: unknown[]) => {
    const [opts] = args
    return typeof opts === 'object' && opts !== null && 'backgroundColor' in opts && opts.backgroundColor === background
  })
  if (index < 0) throw new Error(`no decoration type has background ${background}`)
  return mockCreateDecorationType.mock.results[index]?.value
}

function fakeEditor() {
  const setDecorations = vi.fn()
  const editor = { document: { positionAt: (offset: number) => offset }, setDecorations }
  return { editor: editor as unknown as TextEditor, setDecorations }
}

function rangesFor(setDecorations: ReturnType<typeof vi.fn>, decorationType: unknown): unknown[] {
  const call = setDecorations.mock.calls.find(([type]) => type === decorationType)
  if (!call) throw new Error('decoration type was never set')
  return call[1]
}

describe('DecorationManager', () => {
  const fakeUri = { fsPath: '/test' } as any

  beforeEach(() => { mockCreateDecorationType.mockClear() })

  it('creates decoration types on construction', () => {
    new DecorationManager(fakeUri)
    expect(mockCreateDecorationType).toHaveBeenCalledTimes(11)
  })

  it('creates gutter icons when gutterIcons=true', () => {
    new DecorationManager(fakeUri, undefined, true)
    const hasGutter = mockCreateDecorationType.mock.calls.some(([opts]: any[]) => opts.gutterIconPath !== undefined)
    expect(hasGutter).toBe(true)
  })

  it('skips gutter icons when gutterIcons=false', () => {
    new DecorationManager(fakeUri, undefined, false)
    const hasGutter = mockCreateDecorationType.mock.calls.some(([opts]: any[]) => opts.gutterIconPath !== undefined)
    expect(hasGutter).toBe(false)
  })

  it('rebuild() disposes old types and creates new ones', () => {
    const dm = new DecorationManager(fakeUri, undefined, true)
    const initialCount = mockCreateDecorationType.mock.calls.length
    const disposeMocks = mockCreateDecorationType.mock.results.map(r => r.value.dispose)

    dm.rebuild(false)

    for (const dispose of disposeMocks) expect(dispose).toHaveBeenCalled()
    expect(mockCreateDecorationType).toHaveBeenCalledTimes(initialCount + 11)
  })

  it('rebuild() resets lastHash to force re-render', () => {
    const dm = new DecorationManager(fakeUri)
    ;(dm as any).lastHash = 'some-cached-hash'
    dm.rebuild(true)
    expect((dm as any).lastHash).toBe('')
  })

  it('rebuild(false) creates types without gutter icons', () => {
    const dm = new DecorationManager(fakeUri, undefined, true)
    mockCreateDecorationType.mockClear()
    dm.rebuild(false)
    const hasGutter = mockCreateDecorationType.mock.calls.some(([opts]: any[]) => opts.gutterIconPath !== undefined)
    expect(hasGutter).toBe(false)
  })

  it('dispose() cleans up all decoration types', () => {
    const dm = new DecorationManager(fakeUri)
    const disposeMocks = mockCreateDecorationType.mock.results.map(r => r.value.dispose)
    dm.dispose()
    for (const dispose of disposeMocks) expect(dispose).toHaveBeenCalled()
  })

  it('decorates a comment with an unrecognized type as a comment', () => {
    const dm = new DecorationManager(fakeUri)
    const { comments, resolved } = parsedFromPayload({ type: 'nonsense' })
    const { editor, setDecorations } = fakeEditor()

    dm.update(editor, comments, resolved, true)

    const target = resolved.get('c-1')!
    expect(rangesFor(setDecorations, decorationTypeWithBackground(COMMENT_BACKGROUND))).toEqual([
      { start: target.sourceOffset, end: target.sourceOffset + target.sourceLength },
    ])
  })

  it('decorates a comment with an unrecognized status as open', () => {
    const dm = new DecorationManager(fakeUri)
    const { comments, resolved } = parsedFromPayload({ status: 'nonsense' })
    const { editor, setDecorations } = fakeEditor()

    dm.update(editor, comments, resolved, true)

    expect(rangesFor(setDecorations, decorationTypeWithBackground(COMMENT_BACKGROUND))).toHaveLength(1)
    expect(rangesFor(setDecorations, decorationTypeWithBackground(COMMENT_RESOLVED_BACKGROUND))).toHaveLength(0)
  })
})
