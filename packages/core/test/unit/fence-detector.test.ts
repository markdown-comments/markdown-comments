// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect } from 'vitest'
import { getFencedCodeRanges, isInsideFencedCode } from '../../src/fence-detector'

describe('getFencedCodeRanges', () => {
  it('no fenced blocks returns empty array', () => {
    expect(getFencedCodeRanges('just plain text')).toEqual([])
  })

  it('single backtick fence returns one range', () => {
    const md = '```\ncode\n```'
    const ranges = getFencedCodeRanges(md)
    expect(ranges).toHaveLength(1)
    expect(ranges[0]).toEqual([0, md.length])
  })

  it('single tilde fence returns one range', () => {
    const md = '~~~\ncode\n~~~'
    const ranges = getFencedCodeRanges(md)
    expect(ranges).toHaveLength(1)
    expect(ranges[0]).toEqual([0, md.length])
  })

  it('multiple fenced blocks return multiple ranges', () => {
    const md = '```\na\n```\ntext\n~~~\nb\n~~~'
    const ranges = getFencedCodeRanges(md)
    expect(ranges).toHaveLength(2)
  })

  it('nested fences of different types — inner is content, not a fence', () => {
    const md = '~~~\n```\ninner\n```\n~~~'
    const ranges = getFencedCodeRanges(md)
    expect(ranges).toHaveLength(1)
    expect(ranges[0]).toEqual([0, md.length])
  })

  it('unclosed fence at EOF — no range pushed', () => {
    const md = '```\ncode without closing'
    expect(getFencedCodeRanges(md)).toEqual([])
  })

  it('fence with info string still detected', () => {
    const md = '```javascript\nconsole.log(1)\n```'
    const ranges = getFencedCodeRanges(md)
    expect(ranges).toHaveLength(1)
    expect(ranges[0]).toEqual([0, md.length])
  })

  it('indented fence (up to 3 spaces) is detected', () => {
    const md = '   ```\ncode\n   ```'
    const ranges = getFencedCodeRanges(md)
    expect(ranges).toHaveLength(1)
  })

  it('4+ space indent is NOT a fence', () => {
    const md = '    ```\ncode\n    ```'
    expect(getFencedCodeRanges(md)).toEqual([])
  })

  it('closing fence must use same character as opening', () => {
    const md = '```\ncode\n~~~'
    expect(getFencedCodeRanges(md)).toEqual([])
  })

  it('closing fence must have count >= opening count', () => {
    const md = '````\ncode\n```'
    expect(getFencedCodeRanges(md)).toEqual([])
  })

  it('closing fence with count >= opening count works', () => {
    const md = '```\ncode\n`````'
    const ranges = getFencedCodeRanges(md)
    expect(ranges).toHaveLength(1)
  })

  it('empty fenced block (open + close with nothing between)', () => {
    const md = '```\n```'
    const ranges = getFencedCodeRanges(md)
    expect(ranges).toHaveLength(1)
    expect(ranges[0]).toEqual([0, md.length])
  })

  it('fence with trailing content on closing line is NOT a valid close', () => {
    const md = '```\ncode\n``` extra'
    expect(getFencedCodeRanges(md)).toEqual([])
  })
})

describe('isInsideFencedCode', () => {
  it('offset before any fence returns false', () => {
    expect(isInsideFencedCode(0, [[10, 20]])).toBe(false)
  })

  it('offset inside a fence returns true', () => {
    expect(isInsideFencedCode(15, [[10, 20]])).toBe(true)
  })

  it('offset at fence start boundary returns true', () => {
    expect(isInsideFencedCode(10, [[10, 20]])).toBe(true)
  })

  it('offset at fence end boundary returns false (exclusive end)', () => {
    expect(isInsideFencedCode(20, [[10, 20]])).toBe(false)
  })

  it('offset between two fences returns false', () => {
    expect(isInsideFencedCode(15, [[5, 10], [20, 30]])).toBe(false)
  })

  it('empty ranges array returns false', () => {
    expect(isInsideFencedCode(5, [])).toBe(false)
  })
})
