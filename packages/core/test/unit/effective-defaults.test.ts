// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { effectiveStatus, effectiveType } from '../../src/types'
import { parseComments } from '../../src/comment-parser'
import { updateComment } from '../../src/comment-writer'

import { getFixturesDir } from '../fixtures-path'
const fixturesDir = getFixturesDir()
const read = (name: string) => readFileSync(join(fixturesDir, name), 'utf-8')

describe('effectiveType', () => {
  it.each(['comment', 'suggestion', 'question', 'issue', 'praise'])('keeps the listed type %s', (type) => {
    expect(effectiveType({ type })).toBe(type)
  })

  it('treats a missing type as comment', () => {
    expect(effectiveType({})).toBe('comment')
  })

  it.each(['nonsense', 'needs review', 'Issue', '', ' issue'])('treats the unlisted type %j as comment', (type) => {
    expect(effectiveType({ type })).toBe('comment')
  })

  it.each([42, null, true, ['issue'], { value: 'issue' }])('treats the non-string type %j as comment', (type) => {
    expect(effectiveType({ type })).toBe('comment')
  })

  it('does not treat a name inherited by every object as a type', () => {
    expect(effectiveType({ type: 'constructor' })).toBe('comment')
    expect(effectiveType({ type: 'toString' })).toBe('comment')
  })
})

describe('effectiveStatus', () => {
  it.each(['open', 'resolved', 'archived'])('keeps the listed status %s', (status) => {
    expect(effectiveStatus({ status })).toBe(status)
  })

  it('treats a missing status as open', () => {
    expect(effectiveStatus({})).toBe('open')
  })

  it.each(['nonsense', 'a b', 'Resolved', '', 'archived '])('treats the unlisted status %j as open', (status) => {
    expect(effectiveStatus({ status })).toBe('open')
  })

  it.each([0, null, false, ['resolved'], { value: 'resolved' }])('treats the non-string status %j as open', (status) => {
    expect(effectiveStatus({ status })).toBe('open')
  })
})

describe('defaults over a parsed document', () => {
  const markdown = read('forward-compat.md')
  const comments = parseComments(markdown)

  it('reads an unrecognized type as comment and keeps the parsed value', () => {
    const data = comments[1].data
    expect(effectiveType(data)).toBe('comment')
    expect(data.type).toBe('nitpick' as string)
  })

  it('reads an unrecognized status as open and keeps the parsed value', () => {
    const data = comments[2].data
    expect(effectiveStatus(data)).toBe('open')
    expect(data.status).toBe('deferred' as string)
  })

  // The defaults are a reading of the comment, not a change to it, so an update that
  // writes the whole object back must not add or replace either field.
  it('leaves an unrecognized type in the file when another field is updated', () => {
    const id = comments[1].data.id
    const updated = updateComment(markdown, id, { status: 'resolved' })
    const after = parseComments(updated).find(c => c.data.id === id)
    expect(after?.data.type).toBe('nitpick' as string)
    expect(after?.data.status).toBe('resolved')
  })
})
