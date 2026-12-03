// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect } from 'vitest'
import { parseComments, resolveTargets } from '@markdown-comments/core'
import fs from 'fs'
import path from 'path'

/**
 * Resolve the shared conformance fixtures in `spec/conformance/fixtures`.
 *
 * The corpus lives at the repository root because every implementation of the format
 * validates against the same fixtures. It is found by walking up from the current
 * working directory, so this works whether vitest is invoked from this package or from
 * the repository root.
 */
function getFixturesDir(): string {
  const relative = path.join('spec', 'conformance', 'fixtures')

  let dir = process.cwd()
  for (;;) {
    const candidate = path.join(dir, relative)
    if (fs.existsSync(candidate)) return candidate

    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }

  throw new Error(
    `Cannot find conformance fixtures. Expected to find ${relative} ` +
      `in ${process.cwd()} or one of its parent directories.`
  )
}

const FIXTURES_DIR = getFixturesDir()

function collectFixtures(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...collectFixtures(full))
    } else if (entry.name.endsWith('.md')) {
      files.push(full)
    }
  }
  return files
}

const allFixtures = collectFixtures(FIXTURES_DIR)
const malformedDir = path.join(FIXTURES_DIR, 'malformed')
const wellFormed = allFixtures.filter((f) => !f.startsWith(malformedDir))
const malformed = allFixtures.filter((f) => f.startsWith(malformedDir))

function label(f: string): string {
  return path.relative(FIXTURES_DIR, f)
}

describe('spec conformance: well-formed fixtures', () => {
  it.each(wellFormed)('%s', (fixture) => {
    const content = fs.readFileSync(fixture, 'utf-8')
    const parsed = parseComments(content)
    const resolved = resolveTargets(parsed, content)

    expect(parsed.length).toBeGreaterThan(0)

    for (const comment of parsed) {
      expect(comment.data.id).toBeTruthy()
      expect(comment.data.content).toBeTruthy()
      expect(comment.data.target.exact).toBeTruthy()

      const rt = resolved.get(comment.data.id)
      if (rt) {
        const matched = content.substring(rt.sourceOffset, rt.sourceOffset + rt.sourceLength)
        expect(matched).toBe(comment.data.target.exact)
      }
    }
  })
})

describe('spec conformance: malformed fixtures', () => {
  it.each(malformed)('%s', (fixture) => {
    const content = fs.readFileSync(fixture, 'utf-8')
    // Must not throw — graceful degradation
    const parsed = parseComments(content)
    resolveTargets(parsed, content)
  })
})
