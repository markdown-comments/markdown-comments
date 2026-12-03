// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import type { CommentStore } from '@markdown-comments/core'
import type { PluginSettingsLike } from './types'
import {
  buildOffsetMap,
  buildReverseOffsetMap,
  findTopLevelBlockPositions,
  getBlockText,
  getBlockTextFilter,
  topLevelOf,
} from './source-mapper'
import { wrapRangeFilter } from './post-processor'
import { makeNoticeLinkButton } from './notice'
import { log } from './debug-log'

type CheckStatus = 'pass' | 'fail' | 'inconclusive'

interface CheckResult {
  name: string
  status: CheckStatus
  detail?: string
}

export type CompatOutcome = 'pass' | 'warn' | 'inconclusive'

/**
 * The outcome that one run of the compatibility check reports. When the run reuses the result
 * saved for the same Typora and plugin version, this is that saved result.
 */
export interface CompatCheckStatus {
  typoraVersion: string
  pluginVersion: string
  outcome: CompatOutcome
  /** Epoch ms when the checks that produced the outcome finished. */
  timestamp: number
}

/**
 * The saved result of the last run whose outcome was pass or warn. A run for the same Typora and
 * plugin version reuses it instead of running the checks. An inconclusive outcome is not saved.
 */
export interface CompatCheckCache {
  /** The Typora and plugin versions that the result belongs to, as `"<typora>/<plugin>"`. */
  for: string
  outcome: 'pass' | 'warn'
  /** The per-check results, as the debug log records them. */
  summary: string
  /** Epoch ms when the checks finished. */
  timestamp: number
}

/** Cap iteration in `findTopLevelBlockPositions-complete` on very large documents. */
const MAX_BLOCKS_FOR_POSITIONS_CHECK = 500

/**
 * Best-effort Typora version detection. Probes (in order):
 * 1. `window._options.appVersion` (Typora's internal options object)
 * 2. `process.versions.electron` (Electron version as a proxy)
 * 3. `navigator.userAgent` for `Typora/x.y.z` or Chrome major version
 *
 * Returns `'unknown'` if all sources fail. The checks still run, but their
 * result is not saved, so every load runs them again. A warning dismissed
 * while the version is `'unknown'` stays dismissed only while it stays unknown.
 */
export function getTyporaVersion(): string {
  try {
    const opts = (window as any)._options
    if (opts?.appVersion) return String(opts.appVersion)

    const ev = (globalThis as any)?.process?.versions?.electron
    if (ev) return `electron-${ev}`

    const ua = navigator.userAgent
    const typoraMatch = ua.match(/Typora\/(\d+\.\d+\.\d+)/)
    if (typoraMatch) return typoraMatch[1]
    const chromeMatch = ua.match(/Chrome\/(\d+)/)
    if (chromeMatch) return `chrome-${chromeMatch[1]}`
  } catch { /* swallow */ }

  return 'unknown'
}

interface CheckContext {
  writingArea: HTMLElement
  blockEl: HTMLElement | null    // first [mdtype][cid] block, or null if none
  cid: string | null
  toMarkSource: string | null    // first block's toMark() output, if available
  blockTextFilter: (node: Node) => number
  wrapFilter: (node: Node) => number
}

interface Check {
  name: string
  run(ctx: CheckContext): CheckResult
}

const checks: Check[] = [
  {
    name: 'mdtype-cid-present',
    run(ctx) {
      // No [mdtype][cid] blocks is indistinguishable from an empty
      // document at startup — return inconclusive so the run schedules
      // a retry once content is parsed.
      if (!ctx.blockEl) {
        return { name: 'mdtype-cid-present', status: 'inconclusive', detail: 'no [mdtype][cid] elements found in #write' }
      }
      return { name: 'mdtype-cid-present', status: 'pass' }
    },
  },
  {
    name: 'parentNode-traversal',
    run(ctx) {
      if (!ctx.blockEl) return { name: 'parentNode-traversal', status: 'inconclusive', detail: 'no block to probe' }
      // Find any text node in the block, walk up, expect an Element parent.
      const walker = document.createTreeWalker(ctx.blockEl, NodeFilter.SHOW_TEXT)
      const textNode = walker.nextNode()
      if (!textNode) return { name: 'parentNode-traversal', status: 'inconclusive', detail: 'no text nodes' }
      const parent = (textNode as Text).parentElement
      if (!parent || parent.nodeType !== 1) {
        return { name: 'parentNode-traversal', status: 'fail', detail: `parentElement returned ${parent ? `nodeType ${parent.nodeType}` : 'null'}` }
      }
      return { name: 'parentNode-traversal', status: 'pass' }
    },
  },
  {
    name: 'toMark-available',
    run(ctx) {
      if (!ctx.cid) return { name: 'toMark-available', status: 'inconclusive', detail: 'no cid' }
      let nodeMap: Map<string, any>
      try {
        nodeMap = (window as any).File.editor.nodeMap.allNodes
      } catch (e) {
        return { name: 'toMark-available', status: 'fail', detail: `nodeMap access threw: ${String(e)}` }
      }
      const node = nodeMap.get(ctx.cid)
      if (!node) return { name: 'toMark-available', status: 'fail', detail: `nodeMap.get('${ctx.cid}') returned undefined` }
      if (typeof node.toMark !== 'function') {
        return { name: 'toMark-available', status: 'fail', detail: 'node.toMark is not a function' }
      }
      const out = node.toMark()
      if (typeof out !== 'string') {
        return { name: 'toMark-available', status: 'fail', detail: `toMark() returned ${typeof out}, expected string` }
      }
      return { name: 'toMark-available', status: 'pass' }
    },
  },
  {
    name: 'renderedText-subsequence',
    run(ctx) {
      if (!ctx.blockEl || !ctx.toMarkSource) {
        return { name: 'renderedText-subsequence', status: 'inconclusive', detail: 'no block or toMark source' }
      }
      const rendered = getBlockText(ctx.blockEl)
      if (!rendered) return { name: 'renderedText-subsequence', status: 'inconclusive', detail: 'rendered text is empty' }
      const map = buildOffsetMap(rendered, ctx.toMarkSource)
      if (map[rendered.length] === undefined) {
        return {
          name: 'renderedText-subsequence',
          status: 'fail',
          detail: `buildOffsetMap end sentinel missing — rendered (${rendered.length}) is not a subsequence of toMark (${ctx.toMarkSource.length})`,
        }
      }
      return { name: 'renderedText-subsequence', status: 'pass' }
    },
  },
  {
    name: 'walker-filter-consistent',
    // Refactoring guard: getBlockTextFilter and wrapRangeFilter are the same
    // function today (shared re-export). This check becomes meaningful if
    // wrapTextRange gains indicator-aware logic without updating the export.
    run(ctx) {
      if (!ctx.blockEl) return { name: 'walker-filter-consistent', status: 'inconclusive', detail: 'no block' }
      const collect = (filter: (n: Node) => number): string => {
        const w = document.createTreeWalker(ctx.blockEl!, NodeFilter.SHOW_TEXT, { acceptNode: filter })
        let s = ''
        let n: Text | null
        while ((n = w.nextNode() as Text | null)) s += n.data
        return s
      }
      const fromGetBlockText = getBlockText(ctx.blockEl)
      const fromBlockTextFilter = collect(ctx.blockTextFilter)
      const fromWrapFilter = collect(ctx.wrapFilter)
      if (fromGetBlockText !== fromBlockTextFilter) {
        return { name: 'walker-filter-consistent', status: 'fail', detail: 'getBlockText output diverges from getBlockTextFilter walk' }
      }
      if (fromGetBlockText !== fromWrapFilter) {
        return { name: 'walker-filter-consistent', status: 'fail', detail: 'getBlockText output diverges from wrapRangeFilter walk' }
      }
      return { name: 'walker-filter-consistent', status: 'pass' }
    },
  },
  {
    name: 'offsetMap-valid',
    run(ctx) {
      if (!ctx.blockEl || !ctx.toMarkSource) {
        return { name: 'offsetMap-valid', status: 'inconclusive', detail: 'no block or toMark source' }
      }
      const rendered = getBlockText(ctx.blockEl)
      if (!rendered) return { name: 'offsetMap-valid', status: 'inconclusive', detail: 'rendered text is empty' }
      const map = buildOffsetMap(rendered, ctx.toMarkSource)
      const sentinel = map[rendered.length]
      if (sentinel === undefined) {
        return { name: 'offsetMap-valid', status: 'fail', detail: 'end sentinel missing' }
      }
      if (sentinel !== ctx.toMarkSource.length) {
        return {
          name: 'offsetMap-valid',
          status: 'fail',
          detail: `end sentinel ${sentinel} !== toMark length ${ctx.toMarkSource.length}`,
        }
      }
      return { name: 'offsetMap-valid', status: 'pass' }
    },
  },
  {
    name: 'buildReverseOffsetMap-valid',
    run(ctx) {
      if (!ctx.blockEl || !ctx.toMarkSource) {
        return { name: 'buildReverseOffsetMap-valid', status: 'inconclusive', detail: 'no block or toMark source' }
      }
      const rendered = getBlockText(ctx.blockEl)
      if (!rendered) return { name: 'buildReverseOffsetMap-valid', status: 'inconclusive', detail: 'rendered text is empty' }
      const reverse = buildReverseOffsetMap(rendered, ctx.toMarkSource)
      const sentinel = reverse.get(ctx.toMarkSource.length)
      if (sentinel !== rendered.length) {
        return {
          name: 'buildReverseOffsetMap-valid',
          status: 'fail',
          detail: `reverse end sentinel = ${sentinel}, expected ${rendered.length}`,
        }
      }
      // Monotonicity: scanning keys in ascending order, values must never decrease
      const keys = Array.from(reverse.keys()).sort((a, b) => a - b)
      let prev = -1
      for (const k of keys) {
        const v = reverse.get(k)!
        if (v < prev) {
          return {
            name: 'buildReverseOffsetMap-valid',
            status: 'fail',
            detail: `non-monotonic mapping at md offset ${k}: rendered ${v} < prev ${prev}`,
          }
        }
        prev = v
      }
      return { name: 'buildReverseOffsetMap-valid', status: 'pass' }
    },
  },
  {
    name: 'findTopLevelBlockPositions-complete',
    run(ctx) {
      const all = ctx.writingArea.querySelectorAll('[mdtype][cid]')
      // Top-level blocks only, but bound iteration on huge docs.
      let topLevelCount = 0
      for (const el of Array.from(all)) {
        const e = el as HTMLElement
        if (e.parentElement?.closest('[mdtype][cid]')) continue
        topLevelCount++
        if (topLevelCount > MAX_BLOCKS_FOR_POSITIONS_CHECK) {
          return {
            name: 'findTopLevelBlockPositions-complete',
            status: 'inconclusive',
            detail: 'document too large to validate',
          }
        }
      }
      if (topLevelCount === 0) {
        return { name: 'findTopLevelBlockPositions-complete', status: 'inconclusive', detail: 'no top-level blocks' }
      }

      let md: string
      try {
        md = (window as any).File.editor.getMarkdown()
      } catch (e) {
        return {
          name: 'findTopLevelBlockPositions-complete',
          status: 'fail',
          detail: `getMarkdown() threw: ${String(e)}`,
        }
      }
      if (!md) {
        return { name: 'findTopLevelBlockPositions-complete', status: 'inconclusive', detail: 'getMarkdown() returned empty' }
      }
      const positions = findTopLevelBlockPositions(ctx.writingArea, md)
      if (positions.size !== topLevelCount) {
        return {
          name: 'findTopLevelBlockPositions-complete',
          status: 'fail',
          detail: `resolved ${positions.size}/${topLevelCount} top-level blocks`,
        }
      }
      // Monotonic non-overlap: each block's start ≥ previous block's end.
      let lastEnd = 0
      for (const pos of positions.values()) {
        if (pos.start < lastEnd) {
          return {
            name: 'findTopLevelBlockPositions-complete',
            status: 'fail',
            detail: `block start ${pos.start} < previous end ${lastEnd}`,
          }
        }
        lastEnd = pos.start + pos.length
      }
      return { name: 'findTopLevelBlockPositions-complete', status: 'pass' }
    },
  },
]

/**
 * Resolve the first `[mdtype][cid]` block in `#write` and gather the data
 * required by the DOM-dependent checks. Returns a `CheckContext` with
 * `blockEl: null` when no usable block exists (e.g., empty document).
 */
function buildContext(
  writingArea: HTMLElement,
  walkerFilters: { blockTextFilter: (n: Node) => number; wrapFilter: (n: Node) => number },
): CheckContext {
  const all = writingArea.querySelectorAll('[mdtype][cid]')
  let firstTopLevel: HTMLElement | null = null
  for (const el of Array.from(all)) {
    const e = el as HTMLElement
    if (e.parentElement?.closest('[mdtype][cid]')) continue
    firstTopLevel = e
    break
  }
  // Fall back to any block if we couldn't find a top-level one (e.g., the
  // entire document is a single nested structure — unusual but possible).
  const blockEl = firstTopLevel ?? ((all[0] as HTMLElement | undefined) ?? null)
  // Ensure we treat the topmost ancestor as the block for offset checks.
  const probe = blockEl ? topLevelOf(blockEl) : null
  const cid = probe?.getAttribute('cid') ?? null

  let toMarkSource: string | null = null
  if (probe && cid) {
    try {
      const node = (window as any).File.editor.nodeMap.allNodes.get(cid)
      if (node && typeof node.toMark === 'function') {
        const out = node.toMark()
        if (typeof out === 'string') toMarkSource = out
      }
    } catch { /* swallow — toMark-available will catch the failure */ }
  }

  return {
    writingArea,
    blockEl: probe,
    cid,
    toMarkSource,
    blockTextFilter: walkerFilters.blockTextFilter,
    wrapFilter: walkerFilters.wrapFilter,
  }
}

/**
 * Run every registered check inside its own try/catch. A throwing check
 * produces `inconclusive` so it doesn't prevent later checks from running.
 */
function runChecks(ctx: CheckContext): CheckResult[] {
  const results: CheckResult[] = []
  for (const check of checks) {
    try {
      results.push(check.run(ctx))
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      results.push({ name: check.name, status: 'inconclusive', detail: msg })
      log(`compat-check: ${check.name} threw: ${msg}`)
    }
  }
  return results
}

/**
 * Aggregate per-check results into a top-level outcome:
 * - any `fail` → `'warn'`
 * - else if every DOM-dependent check is `inconclusive` → `'inconclusive'`
 *   (allows the caller to retry)
 * - else → `'pass'`
 */
function aggregate(results: CheckResult[]): CompatOutcome {
  if (results.some(r => r.status === 'fail')) return 'warn'
  // Every check inconclusive (e.g. empty doc / DOM not ready) → a retry
  // can produce a real outcome later.
  if (results.length > 0 && results.every(r => r.status === 'inconclusive')) return 'inconclusive'
  return 'pass'
}

interface RunOptions {
  /** Override version detection (test seam). */
  typoraVersionFn?: () => string
  /** Override `#write` lookup (test seam / multi-window safety). */
  writingArea?: HTMLElement | null
  /** Inject a Notice presenter (test seam). */
  showNotice?: (msg: string, onDismiss: () => void) => void
  /** Comment store used to schedule a one-shot retry on inconclusive results. */
  store?: CommentStore
  /**
   * Receives the outcome of every run, including the retry. A run that
   * reuses the saved result reports that result. The caller keeps it in
   * memory for the settings tab.
   */
  onResult?: (status: CompatCheckStatus) => void
  /**
   * Lifecycle gate. If set and returns `true`, scheduled retries (the
   * `CommentStore.onChange` listener and the 500ms `setTimeout` it spawns)
   * become no-ops. Wired to `Plugin.destroyed` from main.ts so a retry
   * doesn't run after `onunload`.
   */
  isDestroyed?: () => boolean
  /** Internal: marks this run as the retry, prevents infinite re-scheduling. */
  isRetry?: boolean
  /** Override `acceptNode` filters used by `walker-filter-consistent` (test seam). */
  walkerFilters?: {
    blockTextFilter: (node: Node) => number
    wrapFilter: (node: Node) => number
  }
}

/**
 * Top-level entry point. Reports the outcome through `opts.onResult`.
 *
 * The checks run once per Typora and plugin version pair. A pass or warn
 * outcome is saved as `compatCheckCache` with that pair, its per-check
 * summary and its time, unless the Typora version is unknown. A later call
 * for the same pair reuses the saved result and runs no checks. An
 * inconclusive outcome is not saved, so the next load runs the checks again.
 * The pair includes the plugin version because newer plugin code may probe
 * assumptions the older code didn't, so a result must not carry over to
 * another version of either.
 *
 * On `'warn'`, fresh or saved, shows a dismissible Notice unless the user
 * has already dismissed it for this version pair. Dismissing saves that
 * pair as `compatCheckDismissedFor`, for the same reason.
 */
export function runCompatCheck(
  settings: PluginSettingsLike,
  pluginVersion: string,
  opts: RunOptions = {},
): void {
  const typoraVersionFn = opts.typoraVersionFn ?? getTyporaVersion
  const typoraVersion = typoraVersionFn()
  const versionPair = `${typoraVersion}/${pluginVersion}`

  const saved = readSavedResult(settings, versionPair)
  if (saved) {
    log(`compat-check: typora=${typoraVersion} plugin=${pluginVersion} outcome=${saved.outcome}, saved at ${new Date(saved.timestamp).toISOString()}, skipping the checks; ${saved.summary}`)
    opts.onResult?.({ typoraVersion, pluginVersion, outcome: saved.outcome, timestamp: saved.timestamp })
    if (saved.outcome === 'warn') warnUnlessDismissed(settings, versionPair, opts)
    return
  }

  const writingArea = opts.writingArea ?? document.getElementById('write')
  if (!writingArea) {
    log('compat-check: #write not found, skipping')
    return
  }

  const filters = opts.walkerFilters ?? {
    blockTextFilter: getBlockTextFilter,
    wrapFilter: wrapRangeFilter,
  }
  const ctx = buildContext(writingArea, filters)
  const results = runChecks(ctx)
  const outcome = aggregate(results)
  const summary = results.map(r => `${r.name}=${r.status}${r.detail ? ` (${r.detail})` : ''}`).join('; ')
  const timestamp = Date.now()
  log(`compat-check: typora=${typoraVersion} plugin=${pluginVersion} outcome=${outcome}; ${summary}`)
  opts.onResult?.({ typoraVersion, pluginVersion, outcome, timestamp })

  if (outcome === 'inconclusive') {
    // Checks couldn't be evaluated against this document yet. Nothing is
    // saved, so the next load runs them again.
    if (!opts.isRetry && opts.store) {
      log('compat-check: inconclusive, scheduling retry on next CommentStore.onChange')
      let settled = false
      let timeoutId: ReturnType<typeof setTimeout>
      const unsubscribe = opts.store.onChange(() => {
        if (settled) return
        settled = true
        clearTimeout(timeoutId)
        unsubscribe()
        if (opts.isDestroyed?.()) {
          log('compat-check: retry skipped — plugin destroyed')
          return
        }
        // Defer to a 500ms timer so the post-processor's DOM reflow finishes.
        setTimeout(() => {
          if (opts.isDestroyed?.()) {
            log('compat-check: retry skipped — plugin destroyed (timer)')
            return
          }
          runCompatCheck(settings, pluginVersion, { ...opts, isRetry: true })
        }, 500)
      })
      // Safety timeout: if onChange never fires (e.g. empty vault, non-Markdown
      // file), unsubscribe after 60s. The result stays inconclusive until the
      // next load runs the check again.
      timeoutId = setTimeout(() => {
        if (settled) return
        settled = true
        unsubscribe()
        log('compat-check: retry timed out after 60s, result stays inconclusive')
      }, 60_000)
    }
    return
  }

  const result: CompatCheckCache = { for: versionPair, outcome, summary, timestamp }
  // A result saved for an unknown version would also apply after every Typora upgrade.
  if (typoraVersion !== 'unknown') settings.set('compatCheckCache', result)
  if (outcome === 'warn') warnUnlessDismissed(settings, versionPair, opts)
}

/**
 * Returns the saved result if it belongs to `versionPair` and is a pass or
 * warn with every field present, or null otherwise, so that the checks run.
 */
function readSavedResult(settings: PluginSettingsLike, versionPair: string): CompatCheckCache | null {
  const saved = settings.get('compatCheckCache') as Partial<CompatCheckCache> | null | undefined
  if (typeof saved !== 'object' || saved === null) return null
  if (saved.for !== versionPair) return null
  if (saved.outcome !== 'pass' && saved.outcome !== 'warn') return null
  if (typeof saved.summary !== 'string' || typeof saved.timestamp !== 'number') return null
  return { for: saved.for, outcome: saved.outcome, summary: saved.summary, timestamp: saved.timestamp }
}

/** Shows the warning unless the user dismissed it for `versionPair`. */
function warnUnlessDismissed(settings: PluginSettingsLike, versionPair: string, opts: RunOptions): void {
  if (settings.get('compatCheckDismissedFor') === versionPair) return
  showWarningNotice(settings, versionPair, opts)
}

/**
 * Show the user-facing compatibility warning. Mirrors `defaultNotice` from
 * notice.ts — uses the framework `Notice` class via the `typora-plugin-core@v2`
 * symbol, appends Dismiss/Details buttons into `.typ-notice__content`, and
 * falls back to appending directly on `n.containerEl` if the selector
 * doesn't match. Dismiss saves `dismissedFor`, the `<typora>/<plugin>`
 * version pair the warning was shown for.
 */
function showWarningNotice(settings: PluginSettingsLike, dismissedFor: string, opts: RunOptions): void {
  const msg =
    '⚠️ Your Typora version does not match the version this plugin was verified against.\n' +
    'This may cause comment highlights to render incorrectly or other misbehavior.\n' +
    'Try updating the plugin, or update/downgrade Typora to a compatible version.'

  if (opts.showNotice) {
    opts.showNotice(
      msg,
      () => settings.set('compatCheckDismissedFor', dismissedFor),
    )
    return
  }

  const core = (globalThis as any)[Symbol.for('typora-plugin-core@v2')]
  if (!core?.Notice) {
    log('compat-check: Notice class not available, skipping toast')
    return
  }

  const n = new core.Notice(msg, 0)
  n.setCloseable(true)

  const dismissBtn = makeNoticeLinkButton('Dismiss')
  dismissBtn.onclick = () => {
    n.close()
    settings.set('compatCheckDismissedFor', dismissedFor)
  }

  const content = n.containerEl.querySelector('.typ-notice__content')
  if (content) {
    content.appendChild(dismissBtn)
  } else {
    n.containerEl.appendChild(dismissBtn)
  }
  n.show()
}
