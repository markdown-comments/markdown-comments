// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect } from 'vitest'
import { encodeDashes } from '../../src/escaping'

describe('encodeDashes', () => {
  it('empty string returns empty string', () => {
    expect(encodeDashes('')).toBe('')
  })

  it('string with no dashes passes through unchanged', () => {
    expect(encodeDashes('hello world')).toBe('hello world')
  })

  it('single -- is escaped', () => {
    expect(encodeDashes('foo--bar')).toBe('foo\\u002d\\u002dbar')
  })

  it('multiple -- occurrences all escaped', () => {
    expect(encodeDashes('a--b--c')).toBe('a\\u002d\\u002db\\u002d\\u002dc')
  })

  it('triple dash --- becomes \\u002d\\u002d-', () => {
    expect(encodeDashes('---')).toBe('\\u002d\\u002d-')
  })

  it('quadruple dash ---- becomes \\u002d\\u002d\\u002d\\u002d', () => {
    expect(encodeDashes('----')).toBe('\\u002d\\u002d\\u002d\\u002d')
  })

  it('single dash - is NOT escaped', () => {
    expect(encodeDashes('a-b')).toBe('a-b')
  })

  it('does not alter literal \\u002d\\u002d escape sequences (no double-escaping)', () => {
    expect(encodeDashes('\\u002d\\u002d')).toBe('\\u002d\\u002d')
  })

  it('mixed content with dashes in various positions', () => {
    expect(encodeDashes('start--mid-end--final')).toBe(
      'start\\u002d\\u002dmid-end\\u002d\\u002dfinal'
    )
  })
})
