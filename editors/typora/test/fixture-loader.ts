// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Fixture loader for Typora API fixtures.
 *
 * Test infrastructure that loads fixture files extracted from a real Typora
 * process and exposes them via a small lookup API. New tests SHOULD use this
 * loader instead of hardcoding markdown strings into mock functions; that
 * pattern caused tests to drift from real Typora output and shielded the
 * plugin from serialization changes.
 *
 * Fixture format (committed at `test/fixtures/typora-X.Y.Z.json`):
 *  - **Plain array**: `BlockFixture[]` — what the in-Typora extractor produces.
 *  - **Wrapped**: `{ _meta?: { sourceDocHash, typoraVersion, extractedAt },
 *    blocks: BlockFixture[] }` — supported for future-proofing. When
 *    `_meta.sourceDocHash` is present, the loader verifies it matches the
 *    current `test/vault/fixture-source.md` and throws on drift.
 *
 * Tests load fixtures lazily (top of file or in `beforeEach`); the JSON parse
 * cost is small and shared across the run via Node's require cache.
 *
 * To capture a fixture, open `test/vault/fixture-source.md` in Typora, turn on
 * Debug mode in the plugin settings, click "Extract fixtures" and save the JSON
 * as `test/fixtures/typora-<version>.json`, then bump LATEST_FIXTURE below.
 */

import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { vi } from 'vitest'
import type { BlockFixture } from '../src/fixture-extractor'

// Re-export so tests can import the type from the loader without reaching
// into `src/`.
export type { BlockFixture } from '../src/fixture-extractor'

/**
 * The Typora version whose fixture is the default for tests. Bump this when
 * adding a new committed fixture; old fixtures stay as backwards-compat
 * regression checks (see the capture steps in the module doc above).
 *
 * The 1.14.18 capture was taken with Typora's "Display line numbers for
 * code fences" preference on, so its fenced code block carries CodeMirror's
 * line-number gutter. The 1.13.7 capture has the same blocks with the
 * gutter off.
 */
export const LATEST_FIXTURE = '1.14.18'

const __dirname = dirname(fileURLToPath(import.meta.url))
const FIXTURES_DIR = resolve(__dirname, 'fixtures')
const SOURCE_DOC_PATH = resolve(__dirname, 'vault', 'fixture-source.md')

/** Wrapped fixture file shape, see module doc. */
interface FixtureFile {
  _meta?: {
    sourceDocHash?: string
    typoraVersion?: string
    extractedAt?: string
    /** When true, hash validation is skipped (used by hand-crafted placeholders). */
    placeholder?: boolean
  }
  blocks?: BlockFixture[]
}

/**
 * Load the fixture for a Typora version. Defaults to {@link LATEST_FIXTURE};
 * pass an explicit version for backwards-compat regression tests.
 *
 * Throws when the file is missing (with a helpful list of available versions)
 * or when a wrapped fixture's `sourceDocHash` no longer matches the current
 * `fixture-source.md` content (signalling someone edited the source doc
 * without re-extracting).
 */
export function loadFixture(version: string = LATEST_FIXTURE): BlockFixture[] {
  const path = resolve(FIXTURES_DIR, `typora-${version}.json`)
  if (!existsSync(path)) {
    const available = listAvailableVersions()
    throw new Error(
      `Fixture file not found: ${path}\n` +
      `Available versions: ${available.length ? available.join(', ') : '(none)'}\n` +
      `Re-extract via: Settings → Markdown Comments → Debug → Extract fixtures.`
    )
  }
  const content = readFileSync(path, 'utf-8')
  const parsed = JSON.parse(content) as BlockFixture[] | FixtureFile

  let blocks: BlockFixture[]
  let meta: FixtureFile['_meta'] | undefined
  if (Array.isArray(parsed)) {
    blocks = parsed
  } else {
    blocks = parsed.blocks ?? []
    meta = parsed._meta
  }

  if (meta?.sourceDocHash && !meta.placeholder) {
    const expected = computeSourceDocHash()
    if (expected && expected !== meta.sourceDocHash) {
      throw new Error(
        'Fixture is stale — re-extract against the current fixture-source.md'
      )
    }
  }

  return blocks
}

/**
 * Walks the fixture array looking for a heading block whose `toMark` starts
 * with `## scenario: {scenario}\n`. Returns the NEXT non-heading block in
 * the array. If no content block follows before the next scenario heading,
 * returns the matched heading block itself.
 *
 * Throws with a helpful message including the list of known scenarios when
 * the requested scenario is not found.
 *
 * For multi-block scenarios (e.g. `cross-block-3-paragraphs`), use
 * {@link findScenarioBlocks} instead.
 */
export function findScenarioBlock(
  fixtures: BlockFixture[],
  scenario: string
): BlockFixture {
  const headingIdx = findScenarioHeadingIndex(fixtures, scenario)
  if (headingIdx === -1) {
    throwScenarioNotFound(fixtures, scenario)
  }
  for (let j = headingIdx + 1; j < fixtures.length; j++) {
    const next = fixtures[j]
    if (isScenarioHeading(next)) break
    if (next.mdtype !== 'heading') return next
  }
  // No content block before the next scenario heading (or end of array).
  return fixtures[headingIdx]
}

/**
 * Like {@link findScenarioBlock} but returns ALL blocks between the matched
 * scenario heading (exclusive) and the next scenario heading (or end of
 * array). Use for scenarios that span multiple blocks, e.g.
 * `cross-block-3-paragraphs` returns three paragraph blocks.
 *
 * Returns an empty array if the scenario heading exists but has no
 * following blocks (different from {@link findScenarioBlock}, which falls
 * back to the heading itself in that case).
 */
export function findScenarioBlocks(
  fixtures: BlockFixture[],
  scenario: string
): BlockFixture[] {
  const headingIdx = findScenarioHeadingIndex(fixtures, scenario)
  if (headingIdx === -1) {
    throwScenarioNotFound(fixtures, scenario)
  }
  const out: BlockFixture[] = []
  for (let j = headingIdx + 1; j < fixtures.length; j++) {
    const next = fixtures[j]
    if (isScenarioHeading(next)) break
    out.push(next)
  }
  return out
}

/**
 * Configure a Typora-API mock from a single fixture block.
 *
 * Builds a real DOM element (via the test's DOM environment, e.g. happy-dom)
 * matching the captured `mdtype`/`cid`/`innerHTML`, and registers a node in
 * `(window as any).File.editor.nodeMap.allNodes` whose `toMark`,
 * `getDisplayText`, and `getBlockText` are `vi.fn()`s returning the captured
 * values. (They are functions, not raw strings, because production code in
 * `source-mapper.ts` calls `node.toMark()` etc.)
 *
 * Existing nodeMap entries are preserved so callers can populate multiple
 * blocks across calls (e.g. cross-block tests), or use
 * {@link populateNodeMap} for batch setup.
 *
 * Returns the freshly created `blockEl` plus the block's `cid` for
 * convenience.
 */
export function mockBlockFromFixture(
  block: BlockFixture
): { blockEl: HTMLElement; cid: string } {
  if (typeof document === 'undefined') {
    throw new Error(
      'mockBlockFromFixture requires a DOM environment. ' +
      'Set `// @vitest-environment happy-dom` at the top of your test file.'
    )
  }

  const blockEl = createBlockEl(block)

  const win = (typeof window !== 'undefined' ? window : globalThis) as Record<string, any>
  win.File ??= {}
  win.File.editor ??= {}
  win.File.editor.nodeMap ??= {}
  if (!(win.File.editor.nodeMap.allNodes instanceof Map)) {
    win.File.editor.nodeMap.allNodes = new Map()
  }
  const allNodes = win.File.editor.nodeMap.allNodes as Map<string, unknown>
  allNodes.set(block.cid, makeMockNode(block))

  return { blockEl, cid: block.cid }
}

/**
 * Set up a fresh `<div id="write">` writing area populated with the given
 * fixture blocks as children, plus a corresponding global nodeMap and
 * `File.editor.getMarkdown()` mock.
 *
 * For each block, creates a DOM element with the captured `mdtype`, `cid`,
 * and `innerHTML` (or `textContent` fallback), and appends it to the
 * writing area in array order. Replaces `(window as any).File.editor.nodeMap.allNodes`
 * with a fresh Map containing every block's CID, and replaces
 * `(window as any).File.editor.getMarkdown` with a `vi.fn()` returning
 * `getFullMarkdown(blocks)`.
 *
 * Use for tests that exercise document-level mocks — `computeMapping`'s
 * tier 1→2→3 fallback logic, `mapMultiBlockSelection`,
 * `findTopLevelBlockPositions`, and any code that walks `#write` for
 * top-level `[mdtype][cid]` blocks. For single-block tests,
 * {@link mockBlockFromFixture} remains the simpler choice.
 *
 * **Important:** Callers should pass only top-level blocks. If a container
 * block (list, table, blockquote) is included alongside its children, the
 * function skips child blocks whose `cid` already appears inside a
 * previously-appended container's `innerHTML` to avoid duplicate structure.
 *
 * The writing area is appended to `document.body` so DOM-walking code
 * finds it via `document.getElementById('write')`. Tests should clean up
 * via `document.getElementById('write')?.remove()` (or
 * `document.body.innerHTML = ''`) in `afterEach` to keep tests
 * independent.
 *
 * Returns `{ writingArea, blockEls }` where `blockEls` maps each block's
 * CID to its corresponding DOM element.
 */
export function setupWritingArea(blocks: BlockFixture[]): {
  writingArea: HTMLElement
  blockEls: Map<string, HTMLElement>
} {
  if (typeof document === 'undefined') {
    throw new Error(
      'setupWritingArea requires a DOM environment. ' +
      'Set `// @vitest-environment happy-dom` at the top of your test file.'
    )
  }

  const writingArea = document.createElement('div')
  writingArea.id = 'write'
  const blockEls = new Map<string, HTMLElement>()

  // Build the nodeMap from a fresh Map so prior tests' CIDs don't leak in.
  // populateNodeMap also resets the Map but we want to set it up before
  // attaching DOM elements so any synchronous code observing #write during
  // the appendChild loop already sees a consistent nodeMap.
  populateNodeMap(blocks)

  const appendedCids = new Set<string>()
  for (const block of blocks) {
    // Skip child blocks whose cid already appears inside a previously-appended
    // container's innerHTML (avoids duplicate structure for lists/tables/blockquotes).
    if (appendedCids.has(block.cid)) continue
    const blockEl = createBlockEl(block)
    writingArea.appendChild(blockEl)
    blockEls.set(block.cid, blockEl)
    // Track all cids that appear inside this block's innerHTML so we can
    // skip them if they appear later in the array as standalone entries.
    const nested = blockEl.querySelectorAll('[cid]')
    for (const child of nested) {
      const childCid = child.getAttribute('cid')
      if (childCid) appendedCids.add(childCid)
    }
  }

  document.body.appendChild(writingArea)

  const win = (typeof window !== 'undefined' ? window : globalThis) as Record<string, any>
  win.File ??= {}
  win.File.editor ??= {}
  win.File.editor.getMarkdown = vi.fn(() => getFullMarkdown(blocks))

  return { writingArea, blockEls }
}

/**
 * Concatenate every block's `toMark` with `\n` separators. Matches the shape
 * of `File.editor.getMarkdown()` for tests that need full-document context
 * (cross-block selection mapping, find-replace, etc.).
 *
 * Note: this is a best-effort approximation. Real Typora separates blocks
 * with their own newlines; if a fixture's `toMark` already ends in `\n`
 * (typical), an extra `\n` separator still yields a usable two-newline gap
 * between blocks for paragraphs.
 */
export function getFullMarkdown(fixtures: BlockFixture[]): string {
  return fixtures.map(b => b.toMark).join('\n')
}

/**
 * Populate `(window as any).File.editor.nodeMap.allNodes` with every block
 * from the given fixtures. Each entry is a `vi.fn()` triplet matching the
 * shape used by {@link mockBlockFromFixture}. Use ahead of cross-block tests
 * that need every CID resolvable, then attach individual block elements to
 * the DOM as needed.
 *
 * Replaces any existing `allNodes` Map. The caller is responsible for
 * tearing down `window.File` in `afterEach` if isolation is desired.
 */
export function populateNodeMap(fixtures: BlockFixture[]): void {
  const win = (typeof window !== 'undefined' ? window : globalThis) as Record<string, any>
  win.File ??= {}
  win.File.editor ??= {}
  win.File.editor.nodeMap ??= {}
  const allNodes = new Map<string, unknown>()
  for (const block of fixtures) {
    allNodes.set(block.cid, makeMockNode(block))
  }
  win.File.editor.nodeMap.allNodes = allNodes
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

const SCENARIO_HEADING_PREFIX = '## scenario: '

function isScenarioHeading(block: BlockFixture): boolean {
  return (
    block.mdtype === 'heading' &&
    block.toMark.startsWith(SCENARIO_HEADING_PREFIX)
  )
}

function findScenarioHeadingIndex(
  fixtures: BlockFixture[],
  scenario: string
): number {
  // Match either `## scenario: NAME\n` or `## scenario: NAME` at end-of-string
  // — Typora may or may not include the trailing newline.
  const exact = `${SCENARIO_HEADING_PREFIX}${scenario}`
  for (let i = 0; i < fixtures.length; i++) {
    const f = fixtures[i]
    if (f.mdtype !== 'heading') continue
    const tm = f.toMark
    if (tm === exact || tm.startsWith(exact + '\n') || tm.startsWith(exact + '\r')) {
      return i
    }
  }
  return -1
}

function throwScenarioNotFound(fixtures: BlockFixture[], scenario: string): never {
  const known = fixtures
    .filter(isScenarioHeading)
    .map(f => f.toMark.replace(/^## scenario: /, '').replace(/\r?\n.*$/, '').trim())
  throw new Error(
    `Scenario not found in fixtures: '${scenario}'\n` +
    `Known scenarios: ${known.length ? known.join(', ') : '(none)'}\n` +
    `Add a '## scenario: ${scenario}' section to test/vault/fixture-source.md and re-extract.`
  )
}

function listAvailableVersions(): string[] {
  if (!existsSync(FIXTURES_DIR)) return []
  return readdirSync(FIXTURES_DIR)
    .filter(f => f.startsWith('typora-') && f.endsWith('.json'))
    .map(f => f.slice('typora-'.length, -'.json'.length))
    .sort()
}

/**
 * SHA-256 hash of `fixture-source.md` content, normalized to be
 * platform-stable: BOM stripped, trailing whitespace stripped per line, line
 * endings normalized to `\n`. Returns the empty string when the source doc
 * doesn't exist (skipping validation gracefully).
 *
 * Memoized per process — the source doc doesn't change mid-test-run.
 */
let cachedSourceDocHash: string | undefined
function computeSourceDocHash(): string {
  if (cachedSourceDocHash !== undefined) return cachedSourceDocHash
  if (!existsSync(SOURCE_DOC_PATH)) return (cachedSourceDocHash = '')
  const raw = readFileSync(SOURCE_DOC_PATH, 'utf-8')
  const normalized = raw
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map(line => line.replace(/\s+$/, ''))
    .join('\n')
  return (cachedSourceDocHash = createHash('sha256').update(normalized).digest('hex'))
}

/**
 * Map a Typora `mdtype` to a sensible HTML element name for the mock block.
 * Falls back to `<div>` for unrecognized mdtypes — exact tag rarely matters
 * for source mapping (the `mdtype` attribute is what production code reads),
 * but using the natural tag avoids surprises in DOM-traversal tests.
 */
function mdtypeToTag(mdtype: string): string {
  switch (mdtype) {
    case 'heading': return 'h2'
    case 'paragraph': return 'p'
    case 'list': return 'ul'
    case 'item': return 'li'
    case 'fences':
    case 'code':
      return 'pre'
    case 'blockquote': return 'blockquote'
    case 'table': return 'table'
    default: return 'div'
  }
}

/**
 * Build a single block DOM element from a fixture: sets `mdtype`/`cid`
 * attributes, and populates `innerHTML` (preferred — preserves nested
 * formatting spans for realistic TreeWalker output) or `textContent` (when
 * the fixture has no captured `innerHTML`).
 *
 * Shared by {@link mockBlockFromFixture} and {@link setupWritingArea} so
 * single-block and multi-block setup paths produce structurally identical
 * elements.
 */
function createBlockEl(block: BlockFixture): HTMLElement {
  const tag = mdtypeToTag(block.mdtype)
  const blockEl = document.createElement(tag) as HTMLElement
  blockEl.setAttribute('mdtype', block.mdtype)
  blockEl.setAttribute('cid', block.cid)
  if (block.innerHTML) {
    blockEl.innerHTML = withoutTruncationTail(block.innerHTML)
  } else {
    blockEl.textContent = block.textContent
  }
  return blockEl
}

/** Appended by the extractor to an `innerHTML` snapshot it cut short. */
const TRUNCATION_MARK = '\u2026'

/**
 * The extractor cuts a long `innerHTML` snapshot at a fixed length and
 * appends {@link TRUNCATION_MARK}, so the cut can land inside a tag. Drop the
 * mark and any partial tag before it, or the HTML parser turns them into text
 * that the block never had. The parser closes the elements left open.
 */
function withoutTruncationTail(innerHTML: string): string {
  if (!innerHTML.endsWith(TRUNCATION_MARK)) return innerHTML
  const cut = innerHTML.slice(0, -TRUNCATION_MARK.length)
  const lastOpen = cut.lastIndexOf('<')
  return lastOpen > cut.lastIndexOf('>') ? cut.slice(0, lastOpen) : cut
}

/**
 * Build the nodeMap entry for a fixture block. `toMark`, `getDisplayText`,
 * and `getBlockText` are wrapped in `vi.fn()` so tests can spy on calls,
 * and they return the captured fixture values directly. Production code in
 * `source-mapper.ts` calls these as functions (e.g. `node.toMark()`), so
 * raw-string entries would fail — hence the `vi.fn()` wrappers.
 */
function makeMockNode(block: BlockFixture): {
  toMark: ReturnType<typeof vi.fn>
  getDisplayText: ReturnType<typeof vi.fn>
  getBlockText: ReturnType<typeof vi.fn>
} {
  return {
    toMark: vi.fn(() => block.toMark),
    getDisplayText: vi.fn(() => block.getDisplayText),
    getBlockText: vi.fn(() => block.getBlockText),
  }
}
