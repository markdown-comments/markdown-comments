// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { extractFixtures, downloadFixtures, type BlockFixture } from '../../src/fixture-extractor'

beforeEach(() => {
  document.body.innerHTML = ''
  delete (globalThis as Record<string, unknown>).File
})

afterEach(() => {
  document.body.innerHTML = ''
  delete (globalThis as Record<string, unknown>).File
})

describe('extractFixtures', () => {
  // fixture-exempt (block scope): the fixture extractor is the source of
  // fixtures — its tests must construct synthetic Typora-API-shaped mocks
  // (toMark, getDisplayText, getBlockText) by hand and assert that the
  // extractor's output matches. Loading from `mockBlockFromFixture` here
  // would be circular: it would test that the extractor reproduces what
  // the loader already exposes, not that the extractor faithfully reads
  // a synthetic Typora document.
  it('returns an empty array when #write is empty', () => {
    const writingArea = document.createElement('div')
    ;(globalThis as Record<string, unknown>).File = {
      editor: { nodeMap: { allNodes: new Map() } },
    }
    expect(extractFixtures(writingArea)).toEqual([])
  })

  it('captures all required BlockFixture fields for a single paragraph', () => {
    const writingArea = document.createElement('div')
    const p = document.createElement('p')
    p.setAttribute('mdtype', 'paragraph')
    p.setAttribute('cid', 'n1')
    p.appendChild(document.createTextNode('Hello '))
    const strong = document.createElement('strong')
    strong.appendChild(document.createTextNode('world'))
    p.appendChild(strong)
    writingArea.appendChild(p)

    ;(globalThis as Record<string, unknown>).File = {
      editor: {
        nodeMap: {
          allNodes: new Map([
            ['n1', {
              toMark: () => 'Hello **world**',
              getDisplayText: () => 'Hello world',
            }],
          ]),
        },
      },
    }

    const [f] = extractFixtures(writingArea)
    expect(f).toBeDefined()
    expect(f.mdtype).toBe('paragraph')
    expect(f.cid).toBe('n1')
    expect(f.toMark).toBe('Hello **world**')
    expect(f.getDisplayText).toBe('Hello world')
    expect(f.getBlockText).toBe('Hello world')
    expect(f.textContent).toBe('Hello world')
    expect(f.isTopLevel).toBe(true)
    expect(f.parentMdtype).toBeNull()
    expect(f.treeWalkerNodes).toEqual([
      { text: 'Hello ', parentNodeName: 'P', parentClassName: '' },
      { text: 'world', parentNodeName: 'STRONG', parentClassName: '' },
    ])
    expect(typeof f.innerHTML).toBe('string')
  })

  it('captures isTopLevel=false for nested blocks (list items)', () => {
    const writingArea = document.createElement('div')
    const ul = document.createElement('ul')
    ul.setAttribute('mdtype', 'list')
    ul.setAttribute('cid', 'list1')
    const li = document.createElement('li')
    li.setAttribute('mdtype', 'item')
    li.setAttribute('cid', 'item1')
    li.textContent = 'first item'
    ul.appendChild(li)
    writingArea.appendChild(ul)

    ;(globalThis as Record<string, unknown>).File = {
      editor: {
        nodeMap: {
          allNodes: new Map([
            ['list1', { toMark: () => '- first item' }],
            ['item1', { toMark: () => 'first item' }],
          ]),
        },
      },
    }

    const fixtures = extractFixtures(writingArea)
    const list = fixtures.find(f => f.cid === 'list1')!
    const item = fixtures.find(f => f.cid === 'item1')!
    expect(list.isTopLevel).toBe(true)
    expect(list.parentMdtype).toBeNull()
    expect(item.isTopLevel).toBe(false)
    expect(item.parentMdtype).toBe('list')
  })

  it('handles missing nodeMap gracefully — toMark stays empty', () => {
    const writingArea = document.createElement('div')
    const p = document.createElement('p')
    p.setAttribute('mdtype', 'paragraph')
    p.setAttribute('cid', 'orphan')
    p.textContent = 'Hi'
    writingArea.appendChild(p)

    // No File global at all
    const [f] = extractFixtures(writingArea)
    expect(f.cid).toBe('orphan')
    expect(f.toMark).toBe('')
    expect(f.getDisplayText).toBeNull()
    expect(f.getBlockText).toBe('Hi')
  })

  it('skips blocks with empty/missing mdtype or cid', () => {
    const writingArea = document.createElement('div')
    // [mdtype] selector requires the attribute to be present, so a block
    // missing mdtype isn't selected at all. Instead test missing cid:
    const p = document.createElement('p')
    p.setAttribute('mdtype', 'paragraph')
    p.setAttribute('cid', '')
    p.textContent = 'Empty cid'
    writingArea.appendChild(p)

    expect(extractFixtures(writingArea)).toEqual([])
  })

  it('produces output that JSON.stringify serializes without error', () => {
    const writingArea = document.createElement('div')
    const p = document.createElement('p')
    p.setAttribute('mdtype', 'paragraph')
    p.setAttribute('cid', 'n1')
    p.textContent = 'serialize me'
    writingArea.appendChild(p)

    ;(globalThis as Record<string, unknown>).File = {
      editor: {
        nodeMap: {
          allNodes: new Map([['n1', { toMark: () => 'serialize me' }]]),
        },
      },
    }

    const fixtures = extractFixtures(writingArea)
    expect(() => JSON.stringify(fixtures)).not.toThrow()
    const json = JSON.stringify(fixtures)
    const parsed = JSON.parse(json) as BlockFixture[]
    expect(parsed[0].cid).toBe('n1')
  })

  it('truncates very long innerHTML', () => {
    const writingArea = document.createElement('div')
    const p = document.createElement('p')
    p.setAttribute('mdtype', 'paragraph')
    p.setAttribute('cid', 'n1')
    // Build a >2KB innerHTML
    p.innerHTML = '<span>' + 'X'.repeat(3000) + '</span>'
    writingArea.appendChild(p)

    ;(globalThis as Record<string, unknown>).File = {
      editor: { nodeMap: { allNodes: new Map() } },
    }

    const [f] = extractFixtures(writingArea)
    expect(f.innerHTML.length).toBeLessThanOrEqual(2001) // limit + ellipsis
    expect(f.innerHTML.endsWith('\u2026')).toBe(true)
  })

  it('isolates per-block failures — toMark throwing does not abort extraction', () => {
    const writingArea = document.createElement('div')
    for (const cid of ['ok1', 'broken', 'ok2']) {
      const p = document.createElement('p')
      p.setAttribute('mdtype', 'paragraph')
      p.setAttribute('cid', cid)
      p.textContent = cid
      writingArea.appendChild(p)
    }
    ;(globalThis as Record<string, unknown>).File = {
      editor: {
        nodeMap: {
          allNodes: new Map<string, { toMark: () => string }>([
            ['ok1', { toMark: () => 'ok1' }],
            ['broken', { toMark: () => { throw new Error('boom') } }],
            ['ok2', { toMark: () => 'ok2' }],
          ]),
        },
      },
    }

    const fixtures = extractFixtures(writingArea)
    const cids = fixtures.map(f => f.cid)
    expect(cids).toContain('ok1')
    expect(cids).toContain('ok2')
    // 'broken' is dropped because the per-block try/catch caught the
    // toMark() throw before the fixture was pushed
    expect(cids).not.toContain('broken')
  })
})

describe('downloadFixtures', () => {
  it('shows save dialog and writes file via shellRun', async () => {
    const fixtures: BlockFixture[] = [{
      mdtype: 'paragraph', cid: 'n1', toMark: 'hi',
      getDisplayText: 'hi', getBlockText: 'hi', textContent: 'hi',
      treeWalkerNodes: [], innerHTML: '', isTopLevel: true, parentMdtype: null,
    }]

    // Mock shellRun from the shell module
    const mockShellRun = vi.fn()
      .mockResolvedValueOnce('/tmp/test-fixtures.json\n') // save dialog returns path
      .mockResolvedValueOnce('') // printf write succeeds
    vi.doMock('../../src/shell', () => ({ shellRun: mockShellRun }))

    // Re-import to pick up the mock
    const { downloadFixtures: dl } = await import('../../src/fixture-extractor')
    await dl(fixtures, '1.9.4')

    expect(mockShellRun).toHaveBeenCalledTimes(2)
    // First call: osascript save dialog
    expect(mockShellRun.mock.calls[0][0]).toContain('osascript')
    expect(mockShellRun.mock.calls[0][0]).toContain('typora-fixtures-1.9.4')
    // Second call: write file
    expect(mockShellRun.mock.calls[1][0]).toContain('/tmp/test-fixtures.json')

    vi.doUnmock('../../src/shell')
  })

  it('does nothing when user cancels save dialog', async () => {
    const fixtures: BlockFixture[] = [{
      mdtype: 'paragraph', cid: 'n1', toMark: 'hi',
      getDisplayText: 'hi', getBlockText: 'hi', textContent: 'hi',
      treeWalkerNodes: [], innerHTML: '', isTopLevel: true, parentMdtype: null,
    }]

    const mockShellRun = vi.fn().mockRejectedValueOnce(new Error('cancelled'))
    vi.doMock('../../src/shell', () => ({ shellRun: mockShellRun }))

    const { downloadFixtures: dl } = await import('../../src/fixture-extractor')
    await dl(fixtures, '1.9.4')

    // Only the dialog call, no write
    expect(mockShellRun).toHaveBeenCalledTimes(1)

    vi.doUnmock('../../src/shell')
  })
})
