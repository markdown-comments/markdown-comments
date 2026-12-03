// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { CommentStore } from '@markdown-comments/core'
import { getTyporaVersion, runCompatCheck, type CompatCheckStatus } from '../../src/compat-check'
import type { PluginSettingsLike } from '../../src/types'
import { getEntries } from '../../src/debug-log'
import { findScenarioBlock, loadFixture, mockBlockFromFixture } from '../fixture-loader'

// --- helpers ---

/** Arbitrary Typora version used across all compat-check tests. */
const TEST_TYPORA_VERSION = '1.9.4'
/** Arbitrary plugin version used across all compat-check tests. */
const TEST_PLUGIN_VERSION = '0.99.0'
/** The version pair that a run with the shared test versions saves its result for. */
const TEST_VERSION_PAIR = `${TEST_TYPORA_VERSION}/${TEST_PLUGIN_VERSION}`

const fixtures = loadFixture()
const BOLD_FIXTURE = findScenarioBlock(fixtures, 'bold-mid-paragraph')

function makeSettings(overrides: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = {
    compatCheckDismissedFor: '',
    compatCheckCache: null,
    ...overrides,
  }
  return {
    get: (k: string) => data[k],
    // Recorded so that every test can assert exactly what the check wrote.
    set: vi.fn((k: string, v: unknown) => { data[k] = v }),
    onChange: () => () => {},
  }
}

/** A result saved for the shared test versions, as a run that skips the checks reads it. */
function savedResult(outcome: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { for: TEST_VERSION_PAIR, outcome, summary: 'toMark-available=fail (saved)', timestamp: 1_234, ...overrides }
}

/** Asserts that the only write was the result of a run with the shared test versions. */
function expectSaved(settings: ReturnType<typeof makeSettings>, outcome: 'pass' | 'warn'): void {
  expect(settings.set.mock.calls).toEqual([[
    'compatCheckCache',
    { for: TEST_VERSION_PAIR, outcome, summary: expect.stringContaining('mdtype-cid-present='), timestamp: expect.any(Number) },
  ]])
}

type RunOptions = NonNullable<Parameters<typeof runCompatCheck>[2]>

/**
 * Run the check with the shared test versions and collect every status it
 * reports. A retry reports after this returns, into the same array.
 */
function runCheck(settings: PluginSettingsLike, opts: RunOptions = {}): CompatCheckStatus[] {
  const reported: CompatCheckStatus[] = []
  runCompatCheck(settings, TEST_PLUGIN_VERSION, {
    typoraVersionFn: () => TEST_TYPORA_VERSION,
    onResult: status => { reported.push(status) },
    ...opts,
  })
  return reported
}

/** Make toMark-available fail by giving the block a toMark that returns a number. */
function breakToMark(cid: string, sourceText: string): void {
  ;(globalThis as Record<string, unknown>).File = {
    editor: {
      nodeMap: { allNodes: new Map([[cid, { toMark: () => 42 }]]) },
      getMarkdown: () => sourceText,
    },
  }
}

/**
 * An empty `#write`, as at startup before the document renders. Every check
 * is inconclusive on it.
 */
function buildEmptyWritingArea(): HTMLElement {
  // fixture-exempt: an empty document has no fixture, and it is what drives
  // the inconclusive and retry paths.
  const writingArea = document.createElement('div')
  writingArea.id = 'write'
  ;(globalThis as Record<string, unknown>).File = {
    editor: { nodeMap: { allNodes: new Map() }, getMarkdown: () => '' },
  }
  return writingArea
}

/** Render the fixture block into `writingArea`, as when the document finishes loading. */
function renderFixtureInto(writingArea: HTMLElement): void {
  const { blockEl } = mockBlockFromFixture(BOLD_FIXTURE)
  writingArea.appendChild(blockEl)
  const win = (typeof window !== 'undefined' ? window : globalThis) as Record<string, any>
  win.File.editor.getMarkdown = () => BOLD_FIXTURE.toMark
}

/**
 * Build a `#write` element wrapping the latest Typora fixture's
 * `bold-mid-paragraph` block. Returns the writing area, the fixture's
 * `toMark` mock (a `vi.fn`), the block's `cid`, and its source text so
 * tests can assert call counts and override individual nodeMap entries
 * without losing the fixture's getMarkdown.
 *
 * Replaces the previous synthetic `<p>Hello <strong>world</strong></p>`
 * block whose rendered text was shorter than its source — real Typora
 * 1.13.5 has identity mapping for inline formatting (markers are text
 * nodes), and all DOM-dependent compat checks pass on either shape.
 */
function buildSimpleBlock(): {
  writingArea: HTMLElement
  toMark: ReturnType<typeof vi.fn>
  cid: string
  sourceText: string
} {
  const writingArea = document.createElement('div')
  writingArea.id = 'write'

  const { blockEl, cid } = mockBlockFromFixture(BOLD_FIXTURE)
  writingArea.appendChild(blockEl)

  const win = (typeof window !== 'undefined' ? window : globalThis) as Record<string, any>
  win.File.editor.getMarkdown = () => BOLD_FIXTURE.toMark

  const node = win.File.editor.nodeMap.allNodes.get(cid) as { toMark: ReturnType<typeof vi.fn> }
  return { writingArea, toMark: node.toMark, cid, sourceText: BOLD_FIXTURE.toMark }
}

beforeEach(() => {
  // Clean up any state from prior tests
  document.body.innerHTML = ''
  delete (globalThis as Record<string, unknown>).File
})

afterEach(() => {
  document.body.innerHTML = ''
  delete (globalThis as Record<string, unknown>).File
})

// --- getTyporaVersion ---

describe('getTyporaVersion', () => {
  let originalOptions: unknown

  beforeEach(() => {
    originalOptions = (window as unknown as { _options?: unknown })._options
  })

  afterEach(() => {
    if (originalOptions === undefined) {
      delete (window as unknown as { _options?: unknown })._options
    } else {
      ;(window as unknown as { _options?: unknown })._options = originalOptions
    }
  })

  it('reads from window._options.appVersion when present', () => {
    ;(window as unknown as { _options: unknown })._options = { appVersion: '1.9.4' }
    expect(getTyporaVersion()).toBe('1.9.4')
  })

  it('returns "unknown" when no source is available', () => {
    delete (window as unknown as { _options?: unknown })._options
    // happy-dom userAgent doesn't include "Typora/" or "Chrome/" by default
    const ua = navigator.userAgent
    if (/Typora\/|Chrome\//.test(ua)) {
      // Skip if the test environment happens to expose a chrome version
      expect(getTyporaVersion()).toMatch(/^chrome-|^electron-/)
    } else {
      expect(getTyporaVersion()).toBe('unknown')
    }
  })

  it('handles _options access throwing gracefully', () => {
    Object.defineProperty(window, '_options', {
      configurable: true,
      get() { throw new Error('boom') },
    })
    expect(() => getTyporaVersion()).not.toThrow()
    delete (window as unknown as { _options?: unknown })._options
  })
})

// --- runCompatCheck ---

describe('runCompatCheck', () => {
  it('reports "pass" when all checks succeed, and saves it with the versions, the per-check results and the time', () => {
    const { writingArea } = buildSimpleBlock()
    const settings = makeSettings()

    const reported = runCheck(settings, { writingArea })

    expect(reported).toEqual([{
      typoraVersion: TEST_TYPORA_VERSION,
      pluginVersion: TEST_PLUGIN_VERSION,
      outcome: 'pass',
      timestamp: expect.any(Number),
    }])
    expect(settings.set.mock.calls).toEqual([[
      'compatCheckCache',
      {
        for: TEST_VERSION_PAIR,
        outcome: 'pass',
        summary: expect.stringContaining('toMark-available=pass'),
        timestamp: reported[0].timestamp,
      },
    ]])
  })

  it('skips the checks on a second call with the same Typora and plugin version, and reports the saved result', () => {
    const { writingArea, toMark } = buildSimpleBlock()
    const settings = makeSettings()

    const first = runCheck(settings, { writingArea })
    const callsAfterFirst = toMark.mock.calls.length
    expect(callsAfterFirst).toBeGreaterThan(0)
    const second = runCheck(settings, { writingArea })

    expect(toMark.mock.calls.length).toBe(callsAfterFirst)
    expect(second).toEqual(first)
    expectSaved(settings, 'pass')
  })

  it('ignores the result and dismissal keys that earlier versions saved', () => {
    // These keys say that both versions already passed and that a warning was
    // dismissed. The check runs anyway, and the warning is shown.
    const { writingArea, cid, sourceText } = buildSimpleBlock()
    breakToMark(cid, sourceText)
    const settings = makeSettings({
      compatCheckVersion: TEST_TYPORA_VERSION,
      compatCheckPluginVersion: TEST_PLUGIN_VERSION,
      compatCheckResult: 'pass',
      compatCheckDismissed: true,
      compatCheckTimestamp: 1,
    })
    const showNotice = vi.fn()

    const reported = runCheck(settings, { writingArea, showNotice })

    expect(reported.map(s => s.outcome)).toEqual(['warn'])
    expect(showNotice).toHaveBeenCalledOnce()
    expectSaved(settings, 'warn')
  })

  it('shows warning Notice when a check fails', () => {
    const { writingArea, cid, sourceText } = buildSimpleBlock()
    breakToMark(cid, sourceText)
    const settings = makeSettings()
    const showNotice = vi.fn()

    const reported = runCheck(settings, { writingArea, showNotice })

    expect(reported.map(s => s.outcome)).toEqual(['warn'])
    expect(showNotice).toHaveBeenCalled()
    expectSaved(settings, 'warn')
  })

  it('shows the warning on every run until it is dismissed', () => {
    const { writingArea, cid, sourceText } = buildSimpleBlock()
    breakToMark(cid, sourceText)
    const settings = makeSettings()
    const showNotice = vi.fn()

    runCheck(settings, { writingArea, showNotice })
    runCheck(settings, { writingArea, showNotice })

    expect(showNotice).toHaveBeenCalledTimes(2)
    // The second run reused the saved warning and saved nothing.
    expectSaved(settings, 'warn')
  })

  it('dismissing the warning saves only the Typora and plugin version pair', () => {
    const { writingArea, cid, sourceText } = buildSimpleBlock()
    breakToMark(cid, sourceText)
    const settings = makeSettings()
    const showNotice = vi.fn()

    runCheck(settings, { writingArea, showNotice })
    expectSaved(settings, 'warn')
    const onDismiss = showNotice.mock.calls[0][1] as () => void
    onDismiss()

    expect(settings.set.mock.calls.slice(1)).toEqual([
      ['compatCheckDismissedFor', TEST_VERSION_PAIR],
    ])
  })

  it('does not show a warning that was dismissed for the same Typora and plugin version', () => {
    const { writingArea, cid, sourceText } = buildSimpleBlock()
    breakToMark(cid, sourceText)
    const settings = makeSettings({
      compatCheckDismissedFor: TEST_VERSION_PAIR,
    })
    const showNotice = vi.fn()

    const reported = runCheck(settings, { writingArea, showNotice })

    // The checks still ran and found the failure. Only the notice is held back.
    expect(reported.map(s => s.outcome)).toEqual(['warn'])
    expect(showNotice).not.toHaveBeenCalled()
    expectSaved(settings, 'warn')
  })

  it('shows a dismissed warning again after the Typora version changes', () => {
    const { writingArea, cid, sourceText } = buildSimpleBlock()
    breakToMark(cid, sourceText)
    const settings = makeSettings({ compatCheckDismissedFor: `1.8.0/${TEST_PLUGIN_VERSION}` })
    const showNotice = vi.fn()

    runCheck(settings, { writingArea, showNotice })

    expect(showNotice).toHaveBeenCalledOnce()
    expectSaved(settings, 'warn')
  })

  it('shows a dismissed warning again after the plugin version changes', () => {
    const { writingArea, cid, sourceText } = buildSimpleBlock()
    breakToMark(cid, sourceText)
    const settings = makeSettings({ compatCheckDismissedFor: `${TEST_TYPORA_VERSION}/0.3.1` })
    const showNotice = vi.fn()

    runCheck(settings, { writingArea, showNotice })

    expect(showNotice).toHaveBeenCalledOnce()
    expectSaved(settings, 'warn')
  })

  it('thrown error in a check produces inconclusive without aborting', () => {
    // fixture-exempt: synthetic minimal writingArea + nodeMap.get that throws.
    // Real fixtures don't (and shouldn't) raise during nodeMap access — this
    // test exercises the per-check try/catch resilience.
    const writingArea = document.createElement('div')
    writingArea.id = 'write'
    const p = document.createElement('p')
    p.setAttribute('mdtype', 'paragraph')
    p.setAttribute('cid', 'n1')
    p.textContent = 'Hi'
    writingArea.appendChild(p)

    // nodeMap.get throws — toMark-available check should produce
    // status:fail (not crash the whole run)
    ;(globalThis as Record<string, unknown>).File = {
      editor: {
        nodeMap: {
          allNodes: { get() { throw new Error('boom') } },
        },
        getMarkdown: () => 'Hi',
      },
    }

    const settings = makeSettings()

    let reported: CompatCheckStatus[] = []
    expect(() => {
      reported = runCheck(settings, { writingArea })
    }).not.toThrow()
    // The run completed and reported a status
    expect(reported).toHaveLength(1)
    // The throwing checks count as inconclusive and the others pass, so the run passes and is saved.
    expectSaved(settings, 'pass')
  })

  it('reports inconclusive and writes nothing when all DOM checks are inconclusive (empty document)', () => {
    // fixture-exempt: empty document is the explicit test condition (no
    // [mdtype][cid] children, no nodeMap entries). Fixtures always contain
    // populated blocks.
    const writingArea = document.createElement('div')
    writingArea.id = 'write'
    // No [mdtype][cid] children
    ;(globalThis as Record<string, unknown>).File = {
      editor: {
        nodeMap: { allNodes: new Map() },
        getMarkdown: () => '',
      },
    }
    const settings = makeSettings()

    const reported = runCheck(settings, { writingArea })

    expect(reported.map(s => s.outcome)).toEqual(['inconclusive'])
    expect(settings.set).not.toHaveBeenCalled()
  })

  it('schedules retry on inconclusive via CommentStore.onChange', () => {
    // fixture-exempt: empty document drives the inconclusive → retry path.
    const writingArea = document.createElement('div')
    writingArea.id = 'write'
    ;(globalThis as Record<string, unknown>).File = {
      editor: {
        nodeMap: { allNodes: new Map() },
        getMarkdown: () => '',
      },
    }
    const settings = makeSettings()
    const store = new CommentStore()
    const onChangeSpy = vi.spyOn(store, 'onChange')

    runCheck(settings, { writingArea, store })

    expect(onChangeSpy).toHaveBeenCalledTimes(1)
    expect(settings.set).not.toHaveBeenCalled()
  })

  it('retry runs once per onChange firing then unsubscribes', () => {
    // fixture-exempt: this test orchestrates an empty-document → populated
    // transition specifically to drive the inconclusive→retry path. The empty
    // initial state has no fixture analog, and the populated state's exact
    // markdown content is incidental to the retry-mechanism assertions.
    vi.useFakeTimers()
    try {
      const writingArea = document.createElement('div')
      writingArea.id = 'write'
      ;(globalThis as Record<string, unknown>).File = {
        editor: {
          nodeMap: { allNodes: new Map() },
          getMarkdown: () => '',
        },
      }
      const settings = makeSettings()
      const store = new CommentStore()
      const verFn = vi.fn(() => TEST_TYPORA_VERSION)

      const reported = runCheck(settings, {
        typoraVersionFn: verFn,
        writingArea,
        store,
      })

      // First call: inconclusive, scheduled retry
      const callsAfterFirst = verFn.mock.calls.length

      // Now make the document non-empty before the retry fires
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
          nodeMap: { allNodes: new Map([['n1', { toMark: () => 'Hello **world**' }]]) },
          getMarkdown: () => 'Hello **world**',
        },
      }

      // First refresh fires the listener (markdown is "real" so listeners
      // are notified). The listener unsubscribes itself before scheduling
      // the 500ms retry timer.
      store.refresh('Hello **world**\n\n<!-- comment\n{"id":"a","target":{"exact":"world"}}\n-->')
      vi.advanceTimersByTime(500)

      expect(verFn.mock.calls.length).toBeGreaterThan(callsAfterFirst)
      expect(reported.map(s => s.outcome)).toEqual(['inconclusive', 'pass'])
      // Only the retry's pass is saved.
      expectSaved(settings, 'pass')

      // Second refresh — must produce DIFFERENT parsed comments than the
      // first or CommentStore short-circuits without notifying. We add a
      // second comment so the JSON diff is non-empty. The listener was
      // already unsubscribed, so verFn must NOT be called again.
      const callsAfterRetry = verFn.mock.calls.length
      store.refresh(
        'Hello **world**\n\n' +
        '<!-- comment\n{"id":"a","target":{"exact":"world"}}\n-->\n' +
        '<!-- comment\n{"id":"b","target":{"exact":"Hello"}}\n-->'
      )
      vi.advanceTimersByTime(500)
      expect(verFn.mock.calls.length).toBe(callsAfterRetry)
    } finally {
      vi.useRealTimers()
    }
  })

  it('retry path is no-op when isDestroyed returns true', () => {
    // fixture-exempt: empty-document → populated transition that exercises
    // the destruction-guard on the retry path. Same rationale as the retry
    // unsubscribe test above.
    vi.useFakeTimers()
    try {
      const writingArea = document.createElement('div')
      writingArea.id = 'write'
      ;(globalThis as Record<string, unknown>).File = {
        editor: { nodeMap: { allNodes: new Map() }, getMarkdown: () => '' },
      }
      const settings = makeSettings()
      const store = new CommentStore()
      const verFn = vi.fn(() => TEST_TYPORA_VERSION)
      let destroyed = false

      const reported = runCheck(settings, {
        typoraVersionFn: verFn,
        writingArea,
        store,
        isDestroyed: () => destroyed,
      })

      // Simulate plugin unload after the inconclusive run scheduled a retry
      destroyed = true

      const callsBefore = verFn.mock.calls.length
      // Add real content + fire the listener
      const p = document.createElement('p')
      p.setAttribute('mdtype', 'paragraph')
      p.setAttribute('cid', 'n1')
      p.textContent = 'Hi'
      writingArea.appendChild(p)
      ;(globalThis as Record<string, unknown>).File = {
        editor: {
          nodeMap: { allNodes: new Map([['n1', { toMark: () => 'Hi' }]]) },
          getMarkdown: () => 'Hi',
        },
      }
      store.refresh('Hi\n\n<!-- comment\n{"id":"a","target":{"exact":"Hi"}}\n-->')
      vi.advanceTimersByTime(500)

      // Retry was guarded out — verFn not called again, nothing new reported
      expect(verFn.mock.calls.length).toBe(callsBefore)
      expect(reported.map(s => s.outcome)).toEqual(['inconclusive'])
      expect(settings.set).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('still retries when the document renders just before the 60 second limit', () => {
    vi.useFakeTimers()
    try {
      const writingArea = buildEmptyWritingArea()
      const settings = makeSettings()
      const store = new CommentStore()

      const reported = runCheck(settings, { writingArea, store })
      vi.advanceTimersByTime(59_999)
      renderFixtureInto(writingArea)
      store.refresh(BOLD_FIXTURE.toMark)
      vi.advanceTimersByTime(500)

      expect(reported.map(s => s.outcome)).toEqual(['inconclusive', 'pass'])
      expectSaved(settings, 'pass')
    } finally {
      vi.useRealTimers()
    }
  })

  it('stops waiting for a retry after 60 seconds, and writes nothing', () => {
    vi.useFakeTimers()
    try {
      const writingArea = buildEmptyWritingArea()
      const settings = makeSettings()
      const store = new CommentStore()
      const verFn = vi.fn(() => TEST_TYPORA_VERSION)

      const reported = runCheck(settings, { typoraVersionFn: verFn, writingArea, store })
      vi.advanceTimersByTime(60_000)
      expect(getEntries().at(-1)).toContain('retry timed out after 60s')

      // The document renders after the limit. No retry runs.
      renderFixtureInto(writingArea)
      store.refresh(BOLD_FIXTURE.toMark)
      vi.advanceTimersByTime(500)

      expect(verFn).toHaveBeenCalledOnce()
      expect(reported.map(s => s.outcome)).toEqual(['inconclusive'])
      expect(settings.set).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('skips and logs when #write is not in the DOM', () => {
    // fixture-exempt: explicitly tests the missing-#write branch by passing
    // null. There is no DOM (and no fixture) to load.
    const settings = makeSettings()

    const reported = runCheck(settings, { writingArea: null })

    expect(reported).toEqual([])
    expect(settings.set).not.toHaveBeenCalled()
  })

  describe('the saved result', () => {
    it('runs no checks for the same versions, and reports and logs the saved result', () => {
      const { writingArea, toMark } = buildSimpleBlock()
      const settings = makeSettings({ compatCheckCache: savedResult('pass') })

      const reported = runCheck(settings, { writingArea })

      expect(toMark).not.toHaveBeenCalled()
      expect(reported).toEqual([{
        typoraVersion: TEST_TYPORA_VERSION,
        pluginVersion: TEST_PLUGIN_VERSION,
        outcome: 'pass',
        timestamp: 1_234,
      }])
      expect(getEntries().at(-1)).toContain('skipping the checks; toMark-available=fail (saved)')
      expect(settings.set).not.toHaveBeenCalled()
    })

    it('does not need #write when the saved result applies', () => {
      // fixture-exempt: no document at all, because a saved result needs none.
      const settings = makeSettings({ compatCheckCache: savedResult('pass') })

      const reported = runCheck(settings, { writingArea: null })

      expect(reported.map(s => s.outcome)).toEqual(['pass'])
    })

    it.each([
      ['Typora', `1.8.0/${TEST_PLUGIN_VERSION}`],
      ['plugin', `${TEST_TYPORA_VERSION}/0.3.1`],
    ])('runs the checks again when the %s version differs from the saved one, and replaces it', (_which, savedFor) => {
      const { writingArea, toMark } = buildSimpleBlock()
      const settings = makeSettings({ compatCheckCache: savedResult('warn', { for: savedFor }) })

      const reported = runCheck(settings, { writingArea })

      expect(toMark).toHaveBeenCalled()
      expect(reported.map(s => s.outcome)).toEqual(['pass'])
      expect(reported[0].timestamp).not.toBe(1_234)
      expectSaved(settings, 'pass')
    })

    it.each([
      ['an inconclusive result', savedResult('inconclusive')],
      ['a result without a time', savedResult('pass', { timestamp: undefined })],
      ['a result without a summary', savedResult('pass', { summary: undefined })],
      ['a string', 'pass'],
      ['an array', [TEST_VERSION_PAIR, 'pass']],
    ])('runs the checks when the saved value is %s', (_kind, saved) => {
      const { writingArea, toMark } = buildSimpleBlock()
      const settings = makeSettings({ compatCheckCache: saved })

      const reported = runCheck(settings, { writingArea })

      expect(toMark).toHaveBeenCalled()
      expect(reported.map(s => s.outcome)).toEqual(['pass'])
      expectSaved(settings, 'pass')
    })

    it('does not save an inconclusive result, so the next call runs the checks again', () => {
      const writingArea = buildEmptyWritingArea()
      const settings = makeSettings()

      const first = runCheck(settings, { writingArea })
      const second = runCheck(settings, { writingArea })
      expect(settings.set).not.toHaveBeenCalled()

      renderFixtureInto(writingArea)
      const third = runCheck(settings, { writingArea })

      expect([...first, ...second, ...third].map(s => s.outcome)).toEqual(['inconclusive', 'inconclusive', 'pass'])
      expectSaved(settings, 'pass')
    })

    it('does not save a pass while the Typora version is unknown, so the next call runs the checks again', () => {
      const { writingArea, toMark } = buildSimpleBlock()
      const settings = makeSettings()

      const first = runCheck(settings, { writingArea, typoraVersionFn: () => 'unknown' })
      const callsAfterFirst = toMark.mock.calls.length
      expect(callsAfterFirst).toBeGreaterThan(0)
      const second = runCheck(settings, { writingArea, typoraVersionFn: () => 'unknown' })

      expect([...first, ...second].map(s => s.outcome)).toEqual(['pass', 'pass'])
      expect(toMark.mock.calls.length).toBeGreaterThan(callsAfterFirst)
      expect(settings.set).not.toHaveBeenCalled()
    })

    it('shows a saved warning on each call until it is dismissed for those versions', () => {
      // The document passes every check, so only the saved result can warn.
      const { writingArea, toMark } = buildSimpleBlock()
      const settings = makeSettings({ compatCheckCache: savedResult('warn') })
      const showNotice = vi.fn()

      const first = runCheck(settings, { writingArea, showNotice })
      runCheck(settings, { writingArea, showNotice })
      expect(first.map(s => s.outcome)).toEqual(['warn'])
      expect(showNotice).toHaveBeenCalledTimes(2)

      const onDismiss = showNotice.mock.calls[1][1] as () => void
      onDismiss()
      expect(settings.set.mock.calls).toEqual([['compatCheckDismissedFor', TEST_VERSION_PAIR]])

      runCheck(settings, { writingArea, showNotice })
      expect(showNotice).toHaveBeenCalledTimes(2)
      expect(toMark).not.toHaveBeenCalled()
    })

    it('runs the checks for a new Typora version and shows its warning, although the earlier warning was dismissed', () => {
      const { writingArea, cid, sourceText } = buildSimpleBlock()
      breakToMark(cid, sourceText)
      const earlierPair = `1.8.0/${TEST_PLUGIN_VERSION}`
      const settings = makeSettings({
        compatCheckCache: savedResult('warn', { for: earlierPair }),
        compatCheckDismissedFor: earlierPair,
      })
      const showNotice = vi.fn()

      const reported = runCheck(settings, { writingArea, showNotice })

      expect(reported.map(s => s.outcome)).toEqual(['warn'])
      expect(reported[0].timestamp).not.toBe(1_234)
      expect(showNotice).toHaveBeenCalledOnce()
      expectSaved(settings, 'warn')
    })
  })

  describe('per-check failure detection', () => {
    /**
     * Shared helper: run with the canonical happy-path block but inject
     * pinpoint failures via `walkerFilters` or by mutating the global
     * `File.editor` between buildSimpleBlock() and the runCompatCheck call.
     */
    function setupHappyPath() {
      const built = buildSimpleBlock()
      const settings = makeSettings()
      return { ...built, settings }
    }

    it('parentNode-traversal fails when text node has no element parent', () => {
      // fixture-exempt: this test patches parentElement on a text node (via
      // Object.defineProperty) to simulate a non-Element parent — impossible
      // to reproduce against a real fixture DOM. Builds a minimal synthetic
      // writingArea since mockBlockFromFixture's element doesn't expose the
      // patched accessor.
      const { settings } = setupHappyPath()
      // Build a writing area where the only block contains a text node
      // wrapped in a non-Element parent (impossible in real DOM, but we
      // exercise the guard via a mocked block element whose first text
      // node we orphan in-place).
      // Instead simulate by putting a comment node parent — actually
      // happy-dom's TreeWalker still attaches parentElement to elements
      // only. To trigger fail status we patch parentElement on a text
      // node via Object.defineProperty.
      const writingArea = document.createElement('div')
      writingArea.id = 'write'
      const p = document.createElement('p')
      p.setAttribute('mdtype', 'paragraph')
      p.setAttribute('cid', 'n1')
      const txt = document.createTextNode('Hi')
      p.appendChild(txt)
      writingArea.appendChild(p)
      Object.defineProperty(txt, 'parentElement', { configurable: true, get: () => null })
      ;(globalThis as Record<string, unknown>).File = {
        editor: {
          nodeMap: { allNodes: new Map([['n1', { toMark: () => 'Hi' }]]) },
          getMarkdown: () => 'Hi',
        },
      }

      const reported = runCheck(settings, { writingArea })

      expect(reported.map(s => s.outcome)).toEqual(['warn'])
    })

    it('toMark-available fails when nodeMap.get returns undefined', () => {
      const { writingArea, sourceText, settings } = setupHappyPath()
      ;(globalThis as Record<string, unknown>).File = {
        editor: {
          nodeMap: { allNodes: new Map() },
          getMarkdown: () => sourceText,
        },
      }

      const reported = runCheck(settings, { writingArea })

      expect(reported.map(s => s.outcome)).toEqual(['warn'])
    })

    it('toMark-available fails when toMark returns non-string', () => {
      const { writingArea, cid, sourceText, settings } = setupHappyPath()
      ;(globalThis as Record<string, unknown>).File = {
        editor: {
          nodeMap: { allNodes: new Map([[cid, { toMark: () => 42 }]]) },
          getMarkdown: () => sourceText,
        },
      }

      const reported = runCheck(settings, { writingArea })

      expect(reported.map(s => s.outcome)).toEqual(['warn'])
    })

    it('renderedText-subsequence fails when toMark omits rendered chars', () => {
      const { writingArea, cid, settings } = setupHappyPath()
      // Rendered text from the fixture is the full paragraph; source is
      // truncated to "Hello" — alignment can't reach the end sentinel.
      ;(globalThis as Record<string, unknown>).File = {
        editor: {
          nodeMap: { allNodes: new Map([[cid, { toMark: () => 'Hello' }]]) },
          getMarkdown: () => 'Hello',
        },
      }

      const reported = runCheck(settings, { writingArea })

      expect(reported.map(s => s.outcome)).toEqual(['warn'])
    })

    it('walker-filter-consistent fails when injected wrap filter diverges', () => {
      const { writingArea, settings } = setupHappyPath()

      // Inject a wrapFilter that rejects text nodes inside any md-inline
      // wrapper (real Typora uses <span md-inline="strong"|"em"|...> for
      // formatted runs). This makes the walk strictly shorter than
      // getBlockText's walk for any block containing inline formatting.
      const divergentWrap = (node: Node): number => {
        const parent = (node as Text).parentElement
        if (parent?.closest('[md-inline]')) return NodeFilter.FILTER_REJECT
        return NodeFilter.FILTER_ACCEPT
      }

      const reported = runCheck(settings, {
        writingArea,
        walkerFilters: {
          // Production filter on getBlockText side — agrees with default
          blockTextFilter: (node: Node) => {
            const parent = (node as Text).parentElement
            if (parent && parent.nodeType === 1 && parent.closest('.typora-comment-indicator'))
              return NodeFilter.FILTER_REJECT
            return NodeFilter.FILTER_ACCEPT
          },
          wrapFilter: divergentWrap,
        },
      })

      expect(reported.map(s => s.outcome)).toEqual(['warn'])
    })

    it('offsetMap-valid shares the missing-end-sentinel fail surface with renderedText-subsequence', () => {
      // The two checks both fail when buildOffsetMap can't reach
      // rendered.length — they aren't independently isolable. We assert
      // that the shared failure surfaces a 'warn' outcome regardless of
      // which check name appears in the log.
      const { writingArea, cid, settings } = setupHappyPath()
      ;(globalThis as Record<string, unknown>).File = {
        editor: {
          nodeMap: { allNodes: new Map([[cid, { toMark: () => 'Hi' }]]) },
          getMarkdown: () => 'Hi',
        },
      }

      const reported = runCheck(settings, { writingArea })

      expect(reported.map(s => s.outcome)).toEqual(['warn'])
    })

    it('buildReverseOffsetMap-valid is always pass on valid two-pointer alignment (non-monotonic detection unreachable)', () => {
      // Non-monotonic reverse mapping cannot be constructed from real
      // Typora output: the two-pointer alignment in buildReverseOffsetMap
      // walks both indices forward only, so values never decrease. The
      // check exists as a defensive backstop in case future changes break
      // that invariant. Until they do, this test asserts the
      // happy-path pass status.
      const { writingArea, settings } = setupHappyPath()
      const reported = runCheck(settings, { writingArea })
      expect(reported.map(s => s.outcome)).toEqual(['pass'])
    })

    it('findTopLevelBlockPositions-complete fails when getMarkdown is missing a block', () => {
      // fixture-exempt: synthetic two-block setup where one block's toMark
      // doesn't appear in getMarkdown. Real fixtures (and real Typora) keep
      // those in sync — the failure case requires a deliberate mismatch
      // that no fixture scenario captures.
      const writingArea = document.createElement('div')
      writingArea.id = 'write'
      const p1 = document.createElement('p')
      p1.setAttribute('mdtype', 'paragraph')
      p1.setAttribute('cid', 'n1')
      p1.textContent = 'first'
      const p2 = document.createElement('p')
      p2.setAttribute('mdtype', 'paragraph')
      p2.setAttribute('cid', 'n2')
      p2.textContent = 'second'
      writingArea.appendChild(p1)
      writingArea.appendChild(p2)
      ;(globalThis as Record<string, unknown>).File = {
        editor: {
          nodeMap: {
            allNodes: new Map([
              ['n1', { toMark: () => 'first' }],
              ['n2', { toMark: () => 'NOT-IN-MARKDOWN' }],
            ]),
          },
          // Markdown only contains the first block's toMark output
          getMarkdown: () => 'first\n\n',
        },
      }

      const settings = makeSettings()
      const reported = runCheck(settings, { writingArea })

      expect(reported.map(s => s.outcome)).toEqual(['warn'])
    })
  })

  it('marks findTopLevelBlockPositions inconclusive on documents > 500 blocks', () => {
    // fixture-exempt: synthetic 600-block document tests the
    // MAX_BLOCKS_FOR_POSITIONS_CHECK threshold. Real fixtures (currently
    // 18 scenarios / 68 blocks) aren't large enough to exercise this
    // boundary.
    const writingArea = document.createElement('div')
    writingArea.id = 'write'
    const allNodes = new Map<string, { toMark: () => string }>()
    let md = ''
    for (let i = 0; i < 600; i++) {
      const p = document.createElement('p')
      const cid = `n${i}`
      p.setAttribute('mdtype', 'paragraph')
      p.setAttribute('cid', cid)
      p.textContent = `Block ${i}`
      writingArea.appendChild(p)
      allNodes.set(cid, { toMark: () => `Block ${i}` })
      md += `Block ${i}\n\n`
    }
    ;(globalThis as Record<string, unknown>).File = {
      editor: { nodeMap: { allNodes }, getMarkdown: () => md },
    }
    const settings = makeSettings()

    const reported = runCheck(settings, { writingArea })

    // The findTopLevelBlockPositions check should be inconclusive but
    // other checks pass — overall outcome stays 'pass' because the
    // remaining DOM checks succeeded.
    expect(reported.map(s => s.outcome)).toEqual(['pass'])
  })
})
