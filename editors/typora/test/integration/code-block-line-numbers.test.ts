// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment happy-dom
//
// With "Display line numbers for code fences" on, Typora draws CodeMirror's
// line-number gutter inside each fenced code block. The 1.14.18 fixture was
// captured with that preference on and the 1.13.7 fixture with it off, and
// both hold the same `fenced-code-block` scenario.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CommentStore, addComment, type CommentData } from '@markdown-comments/core'
import { CommentPostProcessor } from '../../src/post-processor'
import { getBlockText, getDOMOffsetInBlock, mapSelectionToSource } from '../../src/source-mapper'
import { resolveTargetsToDOM } from '../../src/target-resolver'
import {
  findScenarioBlock,
  getFullMarkdown,
  loadFixture,
  setupWritingArea,
  type BlockFixture,
} from '../fixture-loader'

const LINE_NUMBERS_HIDDEN = '1.13.7'
const LINE_NUMBERS_SHOWN = '1.14.18'
const VERSIONS = [LINE_NUMBERS_HIDDEN, LINE_NUMBERS_SHOWN] as const

interface MountedFence {
  block: BlockFixture
  blockEl: HTMLElement
  writingArea: HTMLElement
}

function mountFence(version: string): MountedFence {
  document.body.innerHTML = ''
  const block = findScenarioBlock(loadFixture(version), 'fenced-code-block')
  const { writingArea, blockEls } = setupWritingArea([block])
  const blockEl = blockEls.get(block.cid)
  if (!blockEl) throw new Error(`no element for ${block.cid}`)
  return { block, blockEl, writingArea }
}

/** The text node of the `x` token on the code block's only line. */
function tokenX(blockEl: HTMLElement): Text {
  const node = blockEl.querySelector('.CodeMirror-code .cm-def')?.firstChild
  if (!(node instanceof Text)) throw new Error('no x token in the code block')
  return node
}

function typoraEditor(): { getMarkdown: () => string } {
  return (globalThis as unknown as { File: { editor: { getMarkdown: () => string } } }).File.editor
}

beforeEach(() => {
  document.body.innerHTML = ''
  delete (globalThis as Record<string, unknown>).File
})

afterEach(() => {
  window.getSelection()?.removeAllRanges()
  document.body.innerHTML = ''
  delete (globalThis as Record<string, unknown>).File
})

describe('fenced code block with line numbers shown or hidden', () => {
  it('the fixtures differ only in the line-number gutter', () => {
    const shown = mountFence(LINE_NUMBERS_SHOWN)
    expect(shown.blockEl.querySelector('.CodeMirror-linenumber')?.textContent).toBe('1')
    const hidden = mountFence(LINE_NUMBERS_HIDDEN)
    expect(hidden.blockEl.querySelector('.CodeMirror-linenumber')).toBeNull()
    expect(shown.block.toMark).toBe(hidden.block.toMark)
  })

  it('getBlockText reads the code and leaves the line numbers out', () => {
    const [hidden, shown] = VERSIONS.map(v => getBlockText(mountFence(v).blockEl))
    expect(hidden).toContain('const x = 42')
    expect(shown).toBe(hidden)
  })

  it('getBlockText leaves out the drawn CodeMirror cursor', () => {
    for (const version of VERSIONS) {
      const { blockEl } = mountFence(version)
      expect(blockEl.querySelector('.CodeMirror-cursors .CodeMirror-cursor')?.textContent, version).toBe('\u00a0')
      expect(getBlockText(blockEl), version).toBe('const x = 42')
    }
  })

  it('getDOMOffsetInBlock gives a code token the same offset', () => {
    const [hidden, shown] = VERSIONS.map(v => {
      const { blockEl } = mountFence(v)
      return getDOMOffsetInBlock(blockEl, tokenX(blockEl), 0)
    })
    expect(shown).toBe(hidden)
  })

  it('a selection on a code token maps to the same source text', () => {
    const [hidden, shown] = VERSIONS.map(v => {
      const { blockEl, writingArea } = mountFence(v)
      const x = tokenX(blockEl)
      const range = document.createRange()
      range.setStart(x, 0)
      range.setEnd(x, 1)
      const sel = window.getSelection()
      if (!sel) throw new Error('no selection object')
      sel.removeAllRanges()
      sel.addRange(range)
      return mapSelectionToSource(sel, writingArea)
    })

    const source = findScenarioBlock(loadFixture(LINE_NUMBERS_HIDDEN), 'fenced-code-block').toMark
    const at = source.indexOf('const x') + 'const '.length
    expect(hidden).toEqual({ targetExact: 'x', prefix: source.slice(0, at), suffix: source.slice(at + 1) })
    expect(shown).toEqual(hidden)
  })

  it('a comment on a line of code resolves to and highlights the whole code block', () => {
    for (const version of VERSIONS) {
      const { block, blockEl, writingArea } = mountFence(version)
      const base = getFullMarkdown([block])
      const comment: CommentData = {
        id: 'c1',
        target: { exact: block.toMark.split('\n')[1] },
        content: 'Check this line',
        created: { timestamp: '2026-01-01T00:00:00Z' },
      }
      const markdown = addComment(base, comment, base.length)
      typoraEditor().getMarkdown = () => markdown
      const store = new CommentStore()
      store.refresh(markdown)

      const resolved = resolveTargetsToDOM(store.getComments(), markdown, writingArea).get('c1')
      expect(resolved?.blocks, version).toHaveLength(1)
      expect(resolved?.blocks[0].blockEl, version).toBe(blockEl)
      expect(resolved?.blocks[0].isRendered, version).toBe(true)

      new CommentPostProcessor(store).process(writingArea)
      expect(blockEl.classList.contains('typora-comment-block-highlight'), version).toBe(true)
      expect(blockEl.getAttribute('data-comment-ids'), version).toBe('c1')
      expect(blockEl.querySelectorAll('.typora-comment-highlight'), version).toHaveLength(0)
    }
  })
})
