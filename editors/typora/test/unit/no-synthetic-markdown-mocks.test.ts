// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment node
//
// Lightweight lint that scans test files in `test/unit/` and `test/integration/`
// for forbidden synthetic-markdown-mock patterns. New tests SHOULD load mocks
// from a real Typora fixture via `mockBlockFromFixture` (test/fixture-loader.ts)
// rather than passing hardcoded markdown strings to mock functions, because
// hardcoded strings encode Typora serialization assumptions that drift on
// upgrade and silently desynchronize tests from real Typora behavior.
//
// A violation is allowed when annotated with `// fixture-exempt: <reason>`,
// either inline (the violation line or one of the next two lines) or in an
// enclosing describe/test scope (a fixture-exempt comment at an indent level
// the violation is nested inside).
//
// This file is itself excluded from the scan: it contains the pattern strings
// as regex literals, which would otherwise self-match.

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const __dirname = dirname(fileURLToPath(import.meta.url))
const PACKAGE_ROOT = resolve(__dirname, '../..')

/**
 * String-literal-bounded markdown-char check. This is the basic pattern
 * (`['"`].*[*_~`#\[\]]`) tightened so the markdown character must appear
 * INSIDE the string literal — otherwise the closing `]` in JS syntax like
 * `}]])` falsely matches even when the string content is plain text such as
 * `'Hi'`. Plain-text mocks are allowed, and the tightening keeps them from
 * being flagged. For backtick template literals,
 * the markdown set excludes `` ` `` (the delimiter); single/double quoted
 * strings keep `` ` `` in the set so code spans like `'a `code` b'` are
 * still caught.
 */
const STRING_WITH_MARKDOWN =
  '(?:' +
  "'[^']*[*_~`#\\[\\]][^']*'" +
  '|' +
  '"[^"]*[*_~`#\\[\\]][^"]*"' +
  '|' +
  '`[^`]*[*_~#\\[\\]][^`]*`' +
  ')'

interface ForbiddenPattern {
  name: string
  regex: RegExp
}

const FORBIDDEN_PATTERNS: ForbiddenPattern[] = [
  {
    name: 'mockToMark.mockReturnValue / mockReturnValueOnce',
    regex: new RegExp(
      'mockToMark\\.mockReturnValue(?:Once)?\\(\\s*' + STRING_WITH_MARKDOWN,
    ),
  },
  {
    name: 'mockGetBlockText.mockReturnValue / mockReturnValueOnce',
    regex: new RegExp(
      'mockGetBlockText\\.mockReturnValue(?:Once)?\\(\\s*' + STRING_WITH_MARKDOWN,
    ),
  },
  {
    name: 'mockToMark.mockResolvedValue',
    regex: new RegExp(
      'mockToMark\\.mockResolvedValue\\(\\s*' + STRING_WITH_MARKDOWN,
    ),
  },
  {
    name: 'inline toMark: () => "..."',
    regex: new RegExp(
      'toMark:\\s*\\(\\)\\s*=>\\s*' + STRING_WITH_MARKDOWN,
    ),
  },
]

/**
 * Matches a `// fixture-exempt[ (optional-tag)]: <reason>` comment with a
 * non-empty reason. The optional `(...)` lets authors tag the scope of the
 * annotation (e.g. `(block scope)`, `(helper)`).
 */
const EXEMPT_RE = /\/\/\s*fixture-exempt\b[^:\n]*:\s*\S/

function leadingIndent(line: string): number {
  let i = 0
  while (i < line.length && (line[i] === ' ' || line[i] === '\t')) i++
  return i
}

/**
 * Returns true if the violation at `lines[violationIdx]` is covered by a
 * `// fixture-exempt: <reason>` annotation, either inline (the violation
 * line itself or one of the next two lines) or in an enclosing scope.
 *
 * Enclosing-scope detection walks upward and tracks the minimum indent
 * level seen so far. It treats a fixture-exempt comment as enclosing only
 * when its indent is `<= minIndentSeen` — that means we have not yet
 * descended past it, so it belongs to a containing block, not a sibling.
 */
function isExempt(lines: string[], violationIdx: number): boolean {
  // 1. Inline: the violation line or the next two lines.
  const lookaheadEnd = Math.min(violationIdx + 2, lines.length - 1)
  for (let i = violationIdx; i <= lookaheadEnd; i++) {
    if (EXEMPT_RE.test(lines[i])) return true
  }

  // 2. Enclosing scope: walk upward.
  let minIndentSeen = leadingIndent(lines[violationIdx])
  for (let i = violationIdx - 1; i >= 0; i--) {
    const line = lines[i]
    if (line.trim() === '') continue
    const indent = leadingIndent(line)
    if (indent > minIndentSeen) continue // sibling or nested scope content
    if (EXEMPT_RE.test(line)) return true
    minIndentSeen = indent
  }
  return false
}

function listTestFiles(roots: string[]): string[] {
  const out: string[] = []
  for (const root of roots) {
    let entries: string[]
    try {
      entries = readdirSync(root)
    } catch {
      continue
    }
    for (const name of entries) {
      const full = join(root, name)
      const stat = statSync(full)
      if (stat.isDirectory()) {
        out.push(...listTestFiles([full]))
      } else if (name.endsWith('.test.ts')) {
        out.push(full)
      }
    }
  }
  return out.sort()
}

describe('no-synthetic-markdown-mocks (meta-test)', () => {
  it('test files mock Typora APIs via mockBlockFromFixture or carry a fixture-exempt annotation', () => {
    const roots = [
      resolve(PACKAGE_ROOT, 'test/unit'),
      resolve(PACKAGE_ROOT, 'test/integration'),
    ]
    const files = listTestFiles(roots)
    const violations: string[] = []
    let scanned = 0

    for (const file of files) {
      // The meta-test itself contains the forbidden patterns as regex
      // literals (and as comment examples) — exclude it from the scan.
      if (basename(file) === 'no-synthetic-markdown-mocks.test.ts') continue
      scanned++

      const content = readFileSync(file, 'utf8')
      const lines = content.split('\n')

      for (let idx = 0; idx < lines.length; idx++) {
        const line = lines[idx]
        for (const { name, regex } of FORBIDDEN_PATTERNS) {
          if (regex.test(line)) {
            if (!isExempt(lines, idx)) {
              const rel = relative(PACKAGE_ROOT, file)
              violations.push(`  ${rel}:${idx + 1}: [${name}]\n    ${line.trim()}`)
            }
            break // one report per line is enough
          }
        }
      }
    }

    expect(
      violations,
      'Synthetic-markdown-mock violations detected. ' +
        'Migrate to mockBlockFromFixture (test/fixture-loader.ts), or annotate ' +
        'with `// fixture-exempt: <reason>` inline (violation line or one of the ' +
        'next two lines) or in an enclosing describe/test scope.\n\n' +
        `Scanned ${scanned} test file(s); ${violations.length} unannotated violation(s):\n\n` +
        violations.join('\n\n'),
    ).toEqual([])
  })
})
