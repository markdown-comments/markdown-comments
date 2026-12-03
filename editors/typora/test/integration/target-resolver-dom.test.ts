// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment happy-dom
//
// fixture-exempt (file scope): the integration tests in this file construct
// hand-crafted DOM/nodeMap pairs to deliberately exercise specific
// resolveTargetsToDOM code paths — asymmetric rendered/source mappings (e.g.
// `## Heading` in source vs `Heading` in the DOM, `**bold**` markers visible
// as text vs hidden, repeated text across blocks, sub-block targets). Real
// Typora 1.13.5 fixtures have identity DOM/source mapping for inline
// formatting (markers are text nodes — see `bold-mid-paragraph` fixture), so
// they cannot reliably reproduce the asymmetric scenarios these tests assert
// on. Migrating them to `mockBlockFromFixture` remains possible follow-up
// cleanup.
import { describe, it, expect, beforeEach } from 'vitest'
import { resolveTargetsToDOM } from '../../src/target-resolver'
import type { ParsedComment } from '../../src/types'

describe('resolveTargetsToDOM', () => {
  beforeEach(() => {
    ;(window as any).File = { editor: { nodeMap: { allNodes: new Map() } } }
  })

  function makeComment(id: string, exact: string, prefix?: string, suffix?: string): ParsedComment {
    return {
      data: {
        id,
        target: { exact, prefix, suffix },
        content: 'test',
        created: { timestamp: '2024-01-01T00:00:00Z', author: 'test' },
      },
      sourceOffset: 0,
      sourceLength: 0,
    }
  }

  function setupBlocks(writingArea: HTMLElement, blocks: Array<{ cid: string; text: string; mdtype?: string }>) {
    const nodeMap = (window as any).File.editor.nodeMap.allNodes
    for (const b of blocks) {
      const el = document.createElement('p')
      el.setAttribute('mdtype', b.mdtype || 'paragraph')
      el.setAttribute('cid', b.cid)
      el.textContent = b.text
      writingArea.appendChild(el)
      nodeMap.set(b.cid, { toMark: () => b.text })
    }
  }

  it('uses prefix/suffix to pick correct block for repeated text', () => {
    const markdown = '## Section A\n\nThe quick brown fox.\n\n## Section B\n\nThe quick brown fox.'
    const writingArea = document.createElement('div')
    setupBlocks(writingArea, [
      { cid: 'n1', text: 'The quick brown fox.' },
      { cid: 'n2', text: 'The quick brown fox.' },
    ])

    const comments = [makeComment('c1', 'The quick brown fox.', '## Section B\n\n')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')

    expect(target).toBeDefined()
    expect(target!.blocks[0].blockEl.getAttribute('cid')).toBe('n2')
  })

  it('resolves to first occurrence when no prefix/suffix', () => {
    const markdown = 'Hello world.\n\nHello world.'
    const writingArea = document.createElement('div')
    setupBlocks(writingArea, [
      { cid: 'n1', text: 'Hello world.' },
      { cid: 'n2', text: 'Hello world.' },
    ])

    const comments = [makeComment('c1', 'Hello world.')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')

    expect(target).toBeDefined()
    expect(target!.blocks[0].blockEl.getAttribute('cid')).toBe('n1')
  })

  it('computes correct local offset within block', () => {
    const markdown = 'The quick brown fox jumps over the lazy dog.'
    const writingArea = document.createElement('div')
    setupBlocks(writingArea, [
      { cid: 'n1', text: 'The quick brown fox jumps over the lazy dog.' },
    ])

    const comments = [makeComment('c1', 'brown fox')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')

    expect(target).toBeDefined()
    expect(target!.blocks[0].startOffset).toBe(10) // "The quick " = 10 chars
    expect(target!.blocks[0].endOffset).toBe(19)   // "brown fox" = 9 chars
  })

  it('uses DOM text offset for headings (markdown syntax stripped)', () => {
    const markdown = '## Discussion Point'
    const writingArea = document.createElement('div')
    // toMark returns markdown with ## prefix, but DOM text has no ##
    const h2 = document.createElement('h2')
    h2.setAttribute('mdtype', 'heading')
    h2.setAttribute('cid', 'n1')
    h2.textContent = 'Discussion Point'
    writingArea.appendChild(h2)
    const nodeMap = (window as any).File.editor.nodeMap.allNodes
    nodeMap.set('n1', { toMark: () => '## Discussion Point' })

    const comments = [makeComment('c1', 'Point')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')

    expect(target).toBeDefined()
    // "Point" is at DOM offset 11 in "Discussion Point", NOT markdown offset 14
    expect(target!.blocks[0].startOffset).toBe(11)
    expect(target!.blocks[0].endOffset).toBe(16)
  })

  it('skips comment blocks when mapping block positions', () => {
    const markdown = 'First paragraph.\n\n<!-- comment\n{"id":"x","target":{"exact":"First paragraph."},"content":"c","created":{"timestamp":"t","author":"a"}}\n-->\n\nSecond paragraph.'
    const writingArea = document.createElement('div')
    setupBlocks(writingArea, [
      { cid: 'n1', text: 'First paragraph.' },
      { cid: 'n2', text: 'Second paragraph.' },
    ])

    const comments = [makeComment('c1', 'Second', 'paragraph.\n\n')]
    // Note: the prefix includes the comment block in the real markdown,
    // but resolveTargets searches the full markdown and the prefix
    // "paragraph.\n\n" won't match because there's a comment block between.
    // So this tests that even without prefix match, the block mapping works.
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')

    expect(target).toBeDefined()
    expect(target!.blocks[0].blockEl.getAttribute('cid')).toBe('n2')
  })

  it('handles tables with ambiguous short cell values without corrupting block positions', () => {
    // Reproduces bug: table_cell toMark() returns short strings like "12"
    // that match at wrong positions in the document, causing currentPos to
    // jump ahead and all subsequent blocks to fail indexOf.
    const markdown =
      '## Draft\n\n' +
      'This draft describes shipping costs for the current quarter.\n\n' +
      '| Item | Qty |\n|------|-----|\n| Apples | 12 |\n| Pears | 8 |\n\n' +
      '## Summary\n\n' +
      'The summary of shipping costs and delivery times needs review.\n\n' +
      '<!-- comment\n{"id":"1","type":"comment","target":{"exact":"shipping costs ","prefix":"The summary of ","suffix":"and delivery times"},"content":"test","created":{"timestamp":"2024-01-01T00:00:00Z","author":"test"}}\n-->'
    const writingArea = document.createElement('div')
    const nodeMap = (window as any).File.editor.nodeMap.allNodes

    // Context section
    setupBlocks(writingArea, [
      { cid: 'n1', text: '## Draft\n', mdtype: 'heading' },
      { cid: 'n2', text: 'This draft describes shipping costs for the current quarter.\n' },
    ])

    // Table (parent) with nested rows/cells — mimics Typora's DOM structure
    const table = document.createElement('table')
    table.setAttribute('mdtype', 'table')
    table.setAttribute('cid', 'n3')
    writingArea.appendChild(table)
    nodeMap.set('n3', { toMark: () => '| Item | Qty |\n|------|-----|\n| Apples | 12 |\n| Pears | 8 |' })

    for (const [cid, mdtype, text] of [
      ['n4', 'table_row', ''],
      ['n5', 'table_cell', 'Item'],
      ['n6', 'table_cell', 'Qty'],
      ['n7', 'table_row', ''],
      ['n8', 'table_cell', 'Apples'],
      ['n9', 'table_cell', '12'],
      ['n10', 'table_row', ''],
      ['n11', 'table_cell', 'Pears'],
      ['n12', 'table_cell', '8'],
    ] as const) {
      const el = document.createElement(mdtype === 'table_row' ? 'tr' : 'td')
      el.setAttribute('mdtype', mdtype)
      el.setAttribute('cid', cid)
      el.textContent = text
      table.appendChild(el)
      nodeMap.set(cid, { toMark: () => text })
    }

    // Summary section (after the table)
    setupBlocks(writingArea, [
      { cid: 'n13', text: '## Summary\n', mdtype: 'heading' },
      { cid: 'n14', text: 'The summary of shipping costs and delivery times needs review.\n' },
    ])

    const comments = [makeComment('1', 'shipping costs ', 'The summary of ', 'and delivery times')]
    // Set sourceOffset/sourceLength to match the comment block position
    comments[0].sourceOffset = markdown.indexOf('<!-- comment')
    comments[0].sourceLength = markdown.length - comments[0].sourceOffset

    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('1')

    expect(target).toBeDefined()
    // Must resolve to the Summary paragraph (n14), NOT the Draft paragraph (n2)
    expect(target!.blocks[0].blockEl.getAttribute('cid')).toBe('n14')
    expect(target!.blocks[0].startOffset).toBe(15) // "The summary of " = 15 chars
    expect(target!.blocks[0].endOffset).toBe(30)   // "shipping costs " = 15 chars
  })

  it('handles lists with short item values without corrupting block positions', () => {
    const markdown =
      'The quick brown fox jumps over the lazy dog.\n\n' +
      '- Yes\n- No\n- Maybe\n\n' +
      'The quick brown fox is very fast.\n'
    const writingArea = document.createElement('div')
    const nodeMap = (window as any).File.editor.nodeMap.allNodes

    setupBlocks(writingArea, [
      { cid: 'n1', text: 'The quick brown fox jumps over the lazy dog.\n' },
    ])

    // List parent with nested list_item > paragraph children
    const list = document.createElement('ul')
    list.setAttribute('mdtype', 'list')
    list.setAttribute('cid', 'n2')
    writingArea.appendChild(list)
    nodeMap.set('n2', { toMark: () => '- Yes\n- No\n- Maybe' })

    for (const [cid, mdtype, text, tag] of [
      ['n3', 'list_item', 'Yes', 'li'],
      ['n4', 'paragraph', 'Yes', 'p'],
      ['n5', 'list_item', 'No', 'li'],
      ['n6', 'paragraph', 'No', 'p'],
      ['n7', 'list_item', 'Maybe', 'li'],
      ['n8', 'paragraph', 'Maybe', 'p'],
    ] as const) {
      const el = document.createElement(tag)
      el.setAttribute('mdtype', mdtype)
      el.setAttribute('cid', cid)
      el.textContent = text
      list.appendChild(el)
      nodeMap.set(cid, { toMark: () => text })
    }

    setupBlocks(writingArea, [
      { cid: 'n9', text: 'The quick brown fox is very fast.\n' },
    ])

    const comments = [makeComment('c1', 'quick brown fox', 'The ', ' is very fast')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')

    expect(target).toBeDefined()
    expect(target!.blocks[0].blockEl.getAttribute('cid')).toBe('n9')
  })

  it('handles blockquotes with ambiguous child content without corrupting block positions', () => {
    const markdown =
      'Important note about the project.\n\n' +
      '> This is important.\n> Very important.\n\n' +
      'Another important note about the project.\n'
    const writingArea = document.createElement('div')
    const nodeMap = (window as any).File.editor.nodeMap.allNodes

    setupBlocks(writingArea, [
      { cid: 'n1', text: 'Important note about the project.\n' },
    ])

    const bq = document.createElement('blockquote')
    bq.setAttribute('mdtype', 'blockquote')
    bq.setAttribute('cid', 'n2')
    writingArea.appendChild(bq)
    nodeMap.set('n2', { toMark: () => '> This is important.\n> Very important.' })

    for (const [cid, text] of [['n3', 'This is important.'], ['n4', 'Very important.']] as const) {
      const p = document.createElement('p')
      p.setAttribute('mdtype', 'paragraph')
      p.setAttribute('cid', cid)
      p.textContent = text
      bq.appendChild(p)
      nodeMap.set(cid, { toMark: () => text })
    }

    setupBlocks(writingArea, [
      { cid: 'n5', text: 'Another important note about the project.\n' },
    ])

    const comments = [makeComment('c1', 'important note', 'Another ', ' about the project')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')

    expect(target).toBeDefined()
    expect(target!.blocks[0].blockEl.getAttribute('cid')).toBe('n5')
  })

  it('handles inline formatting sub-blocks (bold/italic) without corrupting positions', () => {
    // Typora creates [mdtype][cid] elements for inline formatting like <strong>.
    // These are sub-blocks that should be skipped in position mapping.
    // The old code processed them, which could corrupt currentPos.
    const markdown =
      'This has **bold text** in it.\n\n' +
      'Second paragraph with *italic* words.\n\n' +
      'Third paragraph is the target.\n'
    const writingArea = document.createElement('div')
    const nodeMap = (window as any).File.editor.nodeMap.allNodes

    // Paragraph 1 with inline bold sub-block
    const p1 = document.createElement('p')
    p1.setAttribute('mdtype', 'paragraph')
    p1.setAttribute('cid', 'n1')
    p1.textContent = 'This has bold text in it.'
    writingArea.appendChild(p1)
    nodeMap.set('n1', { toMark: () => 'This has **bold text** in it.\n' })

    const strong = document.createElement('strong')
    strong.setAttribute('mdtype', 'strong')
    strong.setAttribute('cid', 'n1a')
    strong.textContent = 'bold text'
    p1.appendChild(strong)
    nodeMap.set('n1a', { toMark: () => '**bold text**' })

    // Paragraph 2 with inline italic sub-block
    const p2 = document.createElement('p')
    p2.setAttribute('mdtype', 'paragraph')
    p2.setAttribute('cid', 'n2')
    p2.textContent = 'Second paragraph with italic words.'
    writingArea.appendChild(p2)
    nodeMap.set('n2', { toMark: () => 'Second paragraph with *italic* words.\n' })

    const em = document.createElement('em')
    em.setAttribute('mdtype', 'em')
    em.setAttribute('cid', 'n2a')
    em.textContent = 'italic'
    p2.appendChild(em)
    nodeMap.set('n2a', { toMark: () => '*italic*' })

    // Paragraph 3 — target
    const p3 = document.createElement('p')
    p3.setAttribute('mdtype', 'paragraph')
    p3.setAttribute('cid', 'n3')
    p3.textContent = 'Third paragraph is the target.'
    writingArea.appendChild(p3)
    nodeMap.set('n3', { toMark: () => 'Third paragraph is the target.\n' })

    const comments = [makeComment('c1', 'Third paragraph is the target')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')

    expect(target).toBeDefined()
    expect(target!.blocks[0].blockEl.getAttribute('cid')).toBe('n3')
    expect(target!.blocks[0].startOffset).toBe(0)
    expect(target!.blocks[0].endOffset).toBe(29) // 'Third paragraph is the target' = 29 chars
  })

  it('handles toMark() returning trailing newlines without corrupting block positions', () => {
    // Typora's toMark() often includes trailing newlines. If blockMd.length
    // overshoots into the next block's territory, currentPos jumps too far
    // and subsequent indexOf calls fail or match at wrong positions.
    const markdown =
      '## Slide 1\n\nFirst paragraph content.\n\n## Slide 2\n\nSecond paragraph content.\n\n## Slide 3\n\nThird paragraph content.\n'
    const writingArea = document.createElement('div')
    const nodeMap = (window as any).File.editor.nodeMap.allNodes

    // Simulate Typora's toMark() including trailing newlines
    const blocks = [
      { cid: 'n1', mdtype: 'heading', tag: 'h2', text: 'Slide 1', toMark: '## Slide 1\n\n' },
      { cid: 'n2', mdtype: 'paragraph', tag: 'p', text: 'First paragraph content.', toMark: 'First paragraph content.\n\n' },
      { cid: 'n3', mdtype: 'heading', tag: 'h2', text: 'Slide 2', toMark: '## Slide 2\n\n' },
      { cid: 'n4', mdtype: 'paragraph', tag: 'p', text: 'Second paragraph content.', toMark: 'Second paragraph content.\n\n' },
      { cid: 'n5', mdtype: 'heading', tag: 'h2', text: 'Slide 3', toMark: '## Slide 3\n\n' },
      { cid: 'n6', mdtype: 'paragraph', tag: 'p', text: 'Third paragraph content.', toMark: 'Third paragraph content.\n' },
    ]

    for (const b of blocks) {
      const el = document.createElement(b.tag)
      el.setAttribute('mdtype', b.mdtype)
      el.setAttribute('cid', b.cid)
      el.textContent = b.text
      writingArea.appendChild(el)
      nodeMap.set(b.cid, { toMark: () => b.toMark })
    }

    // Comment on text in the LAST section
    const comments = [makeComment('c1', 'Third paragraph content', '## Slide 3\n\n')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')

    expect(target).toBeDefined()
    expect(target!.blocks[0].blockEl.getAttribute('cid')).toBe('n6')
  })

  it('handles toMark() with overlapping trailing content across blocks', () => {
    // When toMark() for block N includes the separator newlines that also
    // appear at the start of block N+1's toMark(), currentPos can overshoot.
    const markdown =
      'Alpha paragraph.\n\nBeta paragraph.\n\nGamma paragraph.\n\nDelta paragraph.\n\nEpsilon paragraph.\n'
    const writingArea = document.createElement('div')
    const nodeMap = (window as any).File.editor.nodeMap.allNodes

    const blocks = [
      { cid: 'n1', text: 'Alpha paragraph.', toMark: 'Alpha paragraph.\n\n' },
      { cid: 'n2', text: 'Beta paragraph.', toMark: 'Beta paragraph.\n\n' },
      { cid: 'n3', text: 'Gamma paragraph.', toMark: 'Gamma paragraph.\n\n' },
      { cid: 'n4', text: 'Delta paragraph.', toMark: 'Delta paragraph.\n\n' },
      { cid: 'n5', text: 'Epsilon paragraph.', toMark: 'Epsilon paragraph.\n' },
    ]

    for (const b of blocks) {
      const el = document.createElement('p')
      el.setAttribute('mdtype', 'paragraph')
      el.setAttribute('cid', b.cid)
      el.textContent = b.text
      writingArea.appendChild(el)
      nodeMap.set(b.cid, { toMark: () => b.toMark })
    }

    // Comment targets text in the 5th paragraph
    const comments = [makeComment('c1', 'Epsilon paragraph')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')

    expect(target).toBeDefined()
    expect(target!.blocks[0].blockEl.getAttribute('cid')).toBe('n5')
    expect(target!.blocks[0].startOffset).toBe(0)
    expect(target!.blocks[0].endOffset).toBe(17)
  })

  it('resolves targets in all-sub-block documents via fallback', () => {
    // Document is entirely a table — all blocks are sub-blocks, so
    // blockPositions is empty. Fallback should still find the target.
    const markdown = '| Name | Role |\n|------|------|\n| Alice | Engineer |'
    const writingArea = document.createElement('div')
    const nodeMap = (window as any).File.editor.nodeMap.allNodes

    const table = document.createElement('table')
    table.setAttribute('mdtype', 'table')
    table.setAttribute('cid', 'n1')
    writingArea.appendChild(table)
    nodeMap.set('n1', { toMark: () => markdown })

    for (const [cid, mdtype, text, tag] of [
      ['n2', 'table_row', '', 'tr'],
      ['n3', 'table_cell', 'Alice', 'td'],
      ['n4', 'table_cell', 'Engineer', 'td'],
    ] as const) {
      const el = document.createElement(tag)
      el.setAttribute('mdtype', mdtype)
      el.setAttribute('cid', cid)
      el.textContent = text
      table.appendChild(el)
      nodeMap.set(cid, { toMark: () => text })
    }

    const comments = [makeComment('c1', 'Alice')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')

    expect(target).toBeDefined()
    expect(target!.blocks[0].startOffset).toBe(0)
  })
})

describe('resolveTargetsToDOM with formatted text (getBlockText + mdOffsetToDOMOffset)', () => {
  beforeEach(() => {
    ;(window as any).File = { editor: { nodeMap: { allNodes: new Map() } } }
  })

  function makeComment(id: string, exact: string, prefix?: string, suffix?: string): ParsedComment {
    return {
      data: {
        id,
        target: { exact, prefix, suffix },
        content: 'test',
        created: { timestamp: '2024-01-01T00:00:00Z', author: 'test' },
      },
      sourceOffset: 0,
      sourceLength: 0,
    }
  }

  it('resolves plain text target with correct DOM offsets', () => {
    const markdown = 'Hello world'
    const writingArea = document.createElement('div')
    const nodeMap = (window as any).File.editor.nodeMap.allNodes

    const p = document.createElement('p')
    p.setAttribute('mdtype', 'paragraph')
    p.setAttribute('cid', 'n1')
    p.textContent = 'Hello world'
    writingArea.appendChild(p)
    nodeMap.set('n1', { toMark: () => 'Hello world' })

    const comments = [makeComment('c1', 'world')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')

    expect(target).toBeDefined()
    expect(target!.blocks[0].startOffset).toBe(6)
    expect(target!.blocks[0].endOffset).toBe(11)
  })

  it('resolves bold target using reverse offset map', () => {
    const markdown = 'This has a **bold** word.'
    const writingArea = document.createElement('div')
    const nodeMap = (window as any).File.editor.nodeMap.allNodes

    const p = document.createElement('p')
    p.setAttribute('mdtype', 'paragraph')
    p.setAttribute('cid', 'n1')
    // DOM has the ** markers visible as text (Typora source mode)
    p.textContent = 'This has a **bold** word.'
    writingArea.appendChild(p)
    nodeMap.set('n1', { toMark: () => 'This has a **bold** word.' })

    const comments = [makeComment('c1', 'has a **bold** word')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')

    expect(target).toBeDefined()
    expect(target!.blocks[0].startOffset).toBe(5)
    expect(target!.blocks[0].endOffset).toBe(24)
  })

  it('resolves heading target stripping ## prefix from DOM offsets', () => {
    const markdown = '## My Heading'
    const writingArea = document.createElement('div')
    const nodeMap = (window as any).File.editor.nodeMap.allNodes

    const h2 = document.createElement('h2')
    h2.setAttribute('mdtype', 'heading')
    h2.setAttribute('cid', 'n1')
    // Typora renders heading without ## prefix in DOM text
    h2.textContent = 'My Heading'
    writingArea.appendChild(h2)
    nodeMap.set('n1', { toMark: () => '## My Heading' })

    const comments = [makeComment('c1', '## My Heading')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')

    expect(target).toBeDefined()
    expect(target!.blocks[0].startOffset).toBe(0)
    expect(target!.blocks[0].endOffset).toBe(10)
  })

  it('resolves trailing newline target with correct end offset', () => {
    const markdown = 'some text\n'
    const writingArea = document.createElement('div')
    const nodeMap = (window as any).File.editor.nodeMap.allNodes

    const p = document.createElement('p')
    p.setAttribute('mdtype', 'paragraph')
    p.setAttribute('cid', 'n1')
    p.textContent = 'some text'
    writingArea.appendChild(p)
    nodeMap.set('n1', { toMark: () => 'some text\n' })

    const comments = [makeComment('c1', 'some text\n')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')

    expect(target).toBeDefined()
    expect(target!.blocks[0].startOffset).toBe(0)
    expect(target!.blocks[0].endOffset).toBe(9)
  })

  it('skips unmappable target gracefully', () => {
    const markdown = 'actual text'
    const writingArea = document.createElement('div')
    const nodeMap = (window as any).File.editor.nodeMap.allNodes

    const p = document.createElement('p')
    p.setAttribute('mdtype', 'paragraph')
    p.setAttribute('cid', 'n1')
    p.textContent = 'actual text'
    writingArea.appendChild(p)
    nodeMap.set('n1', { toMark: () => 'actual text' })

    const comments = [makeComment('c1', 'nonexistent')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)

    expect(result.has('c1')).toBe(false)
  })

  it('resolves overlapping targets on same block with correct offsets', () => {
    const markdown = 'The quick brown fox jumps'
    const writingArea = document.createElement('div')
    const nodeMap = (window as any).File.editor.nodeMap.allNodes

    const p = document.createElement('p')
    p.setAttribute('mdtype', 'paragraph')
    p.setAttribute('cid', 'n1')
    p.textContent = 'The quick brown fox jumps'
    writingArea.appendChild(p)
    nodeMap.set('n1', { toMark: () => 'The quick brown fox jumps' })

    const comments = [
      makeComment('c1', 'quick brown'),
      makeComment('c2', 'brown fox'),
    ]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)

    const t1 = result.get('c1')
    const t2 = result.get('c2')
    expect(t1).toBeDefined()
    expect(t2).toBeDefined()
    expect(t1!.blocks[0].startOffset).toBe(4)
    expect(t1!.blocks[0].endOffset).toBe(15)
    expect(t2!.blocks[0].startOffset).toBe(10)
    expect(t2!.blocks[0].endOffset).toBe(19)
  })
})


// ---------------------------------------------------------------------------
// Cross-block resolution — multi-block BlockRange[] behavior
// ---------------------------------------------------------------------------

describe('resolveTargetsToDOM cross-block', () => {
  beforeEach(() => {
    ;(window as any).File = { editor: { nodeMap: { allNodes: new Map() } } }
  })

  function makeComment(id: string, exact: string, prefix?: string, suffix?: string): ParsedComment {
    return {
      data: {
        id,
        target: { exact, prefix, suffix },
        content: 'test',
        created: { timestamp: '2024-01-01T00:00:00Z', author: 'test' },
      },
      sourceOffset: 0,
      sourceLength: 0,
    }
  }

  function setupBlocks(writingArea: HTMLElement, blocks: Array<{ cid: string; text: string; mdtype?: string; tag?: string; toMark?: string }>) {
    const nodeMap = (window as any).File.editor.nodeMap.allNodes
    for (const b of blocks) {
      const el = document.createElement(b.tag || 'p')
      el.setAttribute('mdtype', b.mdtype || 'paragraph')
      el.setAttribute('cid', b.cid)
      el.textContent = b.text
      writingArea.appendChild(el)
      nodeMap.set(b.cid, { toMark: () => b.toMark ?? b.text })
    }
  }

  // single-block returns blocks: [one] (regression)
  it('single-block resolution returns blocks of length 1', () => {
    const markdown = 'Hello world'
    const writingArea = document.createElement('div')
    setupBlocks(writingArea, [{ cid: 'n1', text: 'Hello world' }])

    const comments = [makeComment('c1', 'world')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')
    expect(target).toBeDefined()
    expect(target!.blocks).toHaveLength(1)
    expect(target!.blocks[0].blockEl.getAttribute('cid')).toBe('n1')
  })

  // cross-block 2 paragraphs
  it('cross-block 2 paragraphs returns blocks of length 2 in document order', () => {
    const markdown = 'first paragraph\n\nsecond paragraph'
    const writingArea = document.createElement('div')
    setupBlocks(writingArea, [
      { cid: 'n1', text: 'first paragraph' },
      { cid: 'n2', text: 'second paragraph' },
    ])

    const comments = [makeComment('c1', 'first paragraph\n\nsecond paragraph')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')
    expect(target).toBeDefined()
    expect(target!.blocks).toHaveLength(2)
    expect(target!.blocks[0].blockEl.getAttribute('cid')).toBe('n1')
    expect(target!.blocks[1].blockEl.getAttribute('cid')).toBe('n2')
  })

  // cross-block 3 paragraphs (middle covered fully)
  it('cross-block 3 paragraphs covers middle block fully', () => {
    const markdown = 'one\n\ntwo\n\nthree'
    const writingArea = document.createElement('div')
    setupBlocks(writingArea, [
      { cid: 'n1', text: 'one' },
      { cid: 'n2', text: 'two' },
      { cid: 'n3', text: 'three' },
    ])

    const comments = [makeComment('c1', 'one\n\ntwo\n\nthree')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')
    expect(target).toBeDefined()
    expect(target!.blocks).toHaveLength(3)
    // Middle block fully covered: 0..3
    expect(target!.blocks[1].startOffset).toBe(0)
    expect(target!.blocks[1].endOffset).toBe(3)
  })

  // empty intermediate block (skipped via guard)
  it('empty intermediate block is skipped via guard', () => {
    // Build a 3-block document where the middle block has empty toMark().
    // findTopLevelBlockPositions calls indexOf('') which always matches at
    // currentPos and advances by 0, so the middle block IS in the position
    // map but with length 0. Its half-open intersection with the comment
    // range is empty (relativeStart === relativeEnd === 0) → the
    // computeBlockRange guard rejects it. Outer two blocks resolve normally.
    const markdown = 'one\n\nthree'
    const writingArea = document.createElement('div')
    const nodeMap = (window as any).File.editor.nodeMap.allNodes

    // First block
    const p1 = document.createElement('p')
    p1.setAttribute('mdtype', 'paragraph')
    p1.setAttribute('cid', 'n1')
    p1.textContent = 'one'
    writingArea.appendChild(p1)
    nodeMap.set('n1', { toMark: () => 'one' })

    // Empty intermediate block — DOM presence, no source content
    const p2 = document.createElement('p')
    p2.setAttribute('mdtype', 'paragraph')
    p2.setAttribute('cid', 'n2')
    p2.textContent = ''
    writingArea.appendChild(p2)
    nodeMap.set('n2', { toMark: () => '' })

    // Last block
    const p3 = document.createElement('p')
    p3.setAttribute('mdtype', 'paragraph')
    p3.setAttribute('cid', 'n3')
    p3.textContent = 'three'
    writingArea.appendChild(p3)
    nodeMap.set('n3', { toMark: () => 'three' })

    const comments = [makeComment('c1', 'one\n\nthree')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')
    expect(target).toBeDefined()
    // Empty middle block must be skipped — only 2 BlockRange entries
    expect(target!.blocks).toHaveLength(2)
    const cids = target!.blocks.map(b => b.blockEl.getAttribute('cid'))
    expect(cids).not.toContain('n2')
    expect(cids).toEqual(['n1', 'n3'])
  })

  // cross-block with code fence in middle
  it('cross-block with code fence in middle: middle block isRendered: true', () => {
    const markdown = 'before\n\n```\ncode\n```\n\nafter'
    const writingArea = document.createElement('div')
    setupBlocks(writingArea, [
      { cid: 'n1', text: 'before' },
      { cid: 'n2', mdtype: 'fences', text: '```\ncode\n```', toMark: '```\ncode\n```' },
      { cid: 'n3', text: 'after' },
    ])

    const comments = [makeComment('c1', 'before\n\n```\ncode\n```\n\nafter')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')
    expect(target).toBeDefined()
    expect(target!.blocks).toHaveLength(3)
    expect(target!.blocks[1].isRendered).toBe(true)
    expect(target!.blocks[0].isRendered).toBe(false)
    expect(target!.blocks[2].isRendered).toBe(false)
  })

  // mermaid block
  it('cross-block where one block is mermaid: returns BlockRange with isRendered: true', () => {
    const markdown = 'before\n\n```mermaid\ngraph TD\n```\n\nafter'
    const writingArea = document.createElement('div')
    setupBlocks(writingArea, [
      { cid: 'n1', text: 'before' },
      { cid: 'n2', mdtype: 'mermaid', text: 'graph TD', toMark: '```mermaid\ngraph TD\n```' },
      { cid: 'n3', text: 'after' },
    ])

    const comments = [makeComment('c1', 'before\n\n```mermaid\ngraph TD\n```\n\nafter')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')
    expect(target).toBeDefined()
    expect(target!.blocks.find(b => b.blockEl.getAttribute('cid') === 'n2')?.isRendered).toBe(true)
  })

  // nodeMap lacks intermediate block
  it('skips intermediate block when nodeMap lacks an entry but resolves outer blocks', () => {
    const markdown = 'one\n\ntwo\n\nthree'
    const writingArea = document.createElement('div')
    setupBlocks(writingArea, [
      { cid: 'n1', text: 'one' },
      { cid: 'n2', text: 'two' },
      { cid: 'n3', text: 'three' },
    ])
    // Remove n2 from nodeMap to simulate missing entry
    ;(window as any).File.editor.nodeMap.allNodes.delete('n2')

    const comments = [makeComment('c1', 'one\n\ntwo\n\nthree')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')
    expect(target).toBeDefined()
    // n2 had no toMark → no blockPos → not in covering set
    const cids = target!.blocks.map(b => b.blockEl.getAttribute('cid'))
    expect(cids).not.toContain('n2')
  })

  // backward-compat: single-block exact text resolves via fallback
  it('comment with single-block exact matches via single-block path', () => {
    const markdown = 'Hello world'
    const writingArea = document.createElement('div')
    setupBlocks(writingArea, [{ cid: 'n1', text: 'Hello world' }])

    const comments = [makeComment('c1', 'world')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')
    expect(target).toBeDefined()
    expect(target!.blocks).toHaveLength(1)
  })

  // trailing \n semantics (capture strips, resolve doesn't add back)
  it('exact stored without trailing newline resolves correctly', () => {
    const markdown = 'first paragraph\n\nsecond paragraph'
    const writingArea = document.createElement('div')
    setupBlocks(writingArea, [
      { cid: 'n1', text: 'first paragraph' },
      { cid: 'n2', text: 'second paragraph' },
    ])

    // No trailing \n on exact (capture strips it)
    const comments = [makeComment('c1', 'first paragraph\n\nsecond paragraph')]
    const result = resolveTargetsToDOM(comments, markdown, writingArea)
    const target = result.get('c1')
    expect(target).toBeDefined()
    expect(target!.blocks[1].endOffset).toBe('second paragraph'.length)
  })
})
