// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect } from 'vitest'
import { segmentOverlaps } from '../../src/types'

describe('segmentOverlaps', () => {
  it('empty input returns empty array', () => {
    expect(segmentOverlaps([])).toEqual([])
  })

  it('single range returns single segment', () => {
    expect(segmentOverlaps([{ start: 0, end: 10, commentId: 'a' }])).toEqual([
      { start: 0, end: 10, commentIds: ['a'] },
    ])
  })

  it('two non-overlapping ranges return two separate segments', () => {
    const result = segmentOverlaps([
      { start: 0, end: 5, commentId: 'a' },
      { start: 10, end: 15, commentId: 'b' },
    ])
    expect(result).toEqual([
      { start: 0, end: 5, commentIds: ['a'] },
      { start: 10, end: 15, commentIds: ['b'] },
    ])
  })

  it('two overlapping ranges produce 3 segments', () => {
    const result = segmentOverlaps([
      { start: 0, end: 10, commentId: 'a' },
      { start: 5, end: 15, commentId: 'b' },
    ])
    expect(result).toEqual([
      { start: 0, end: 5, commentIds: ['a'] },
      { start: 5, end: 10, commentIds: ['a', 'b'] },
      { start: 10, end: 15, commentIds: ['b'] },
    ])
  })

  it('three ranges with partial overlaps', () => {
    const result = segmentOverlaps([
      { start: 0, end: 10, commentId: 'a' },
      { start: 5, end: 15, commentId: 'b' },
      { start: 12, end: 20, commentId: 'c' },
    ])
    expect(result).toEqual([
      { start: 0, end: 5, commentIds: ['a'] },
      { start: 5, end: 10, commentIds: ['a', 'b'] },
      { start: 10, end: 12, commentIds: ['b'] },
      { start: 12, end: 15, commentIds: ['b', 'c'] },
      { start: 15, end: 20, commentIds: ['c'] },
    ])
  })

  it('identical ranges produce one segment with both IDs', () => {
    const result = segmentOverlaps([
      { start: 0, end: 10, commentId: 'a' },
      { start: 0, end: 10, commentId: 'b' },
    ])
    expect(result).toEqual([
      { start: 0, end: 10, commentIds: ['a', 'b'] },
    ])
  })

  it('adjacent ranges (end of one = start of next) — no overlap', () => {
    const result = segmentOverlaps([
      { start: 0, end: 5, commentId: 'a' },
      { start: 5, end: 10, commentId: 'b' },
    ])
    expect(result).toEqual([
      { start: 0, end: 5, commentIds: ['a'] },
      { start: 5, end: 10, commentIds: ['b'] },
    ])
  })

  it('range fully contained within another', () => {
    const result = segmentOverlaps([
      { start: 0, end: 20, commentId: 'outer' },
      { start: 5, end: 10, commentId: 'inner' },
    ])
    expect(result).toEqual([
      { start: 0, end: 5, commentIds: ['outer'] },
      { start: 5, end: 10, commentIds: ['outer', 'inner'] },
      { start: 10, end: 20, commentIds: ['outer'] },
    ])
  })

  it('many ranges with complex overlaps', () => {
    const result = segmentOverlaps([
      { start: 0, end: 30, commentId: 'a' },
      { start: 5, end: 15, commentId: 'b' },
      { start: 10, end: 25, commentId: 'c' },
      { start: 20, end: 35, commentId: 'd' },
    ])
    expect(result).toEqual([
      { start: 0, end: 5, commentIds: ['a'] },
      { start: 5, end: 10, commentIds: ['a', 'b'] },
      { start: 10, end: 15, commentIds: ['a', 'b', 'c'] },
      { start: 15, end: 20, commentIds: ['a', 'c'] },
      { start: 20, end: 25, commentIds: ['a', 'c', 'd'] },
      { start: 25, end: 30, commentIds: ['a', 'd'] },
      { start: 30, end: 35, commentIds: ['d'] },
    ])
  })
})
