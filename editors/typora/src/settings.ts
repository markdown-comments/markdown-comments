// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { SettingTab } from '@typora-community-plugin/core'
import type { PluginSettingsLike } from './types'
import { getEntries } from './debug-log'
import { downloadFixtures, extractFixtures } from './fixture-extractor'
import { getTyporaVersion, type CompatCheckCache, type CompatCheckStatus } from './compat-check'
import { showShortNotice } from './notice'

export interface CommentSettings {
  authorName: string
  showResolved: boolean
  showArchived: boolean
  highlightOpacity: number
  // The Typora and plugin versions, as "<typora>/<plugin>", that the user dismissed
  // the compatibility warning for (see src/compat-check.ts).
  compatCheckDismissedFor: string
  // The compatibility check's last pass or warn result and the versions it belongs to.
  // A load with the same versions reuses it instead of running the checks.
  compatCheckCache: CompatCheckCache | null
  // Whether the one-time "set an author name" prompt has been shown. Paired with an
  // empty authorName so that someone who deliberately wants unattributed comments is
  // asked once and then left alone.
  authorNamePromptSeen: boolean
  // Debug mode (gates fixture extractor and other dev-only UI)
  debugMode: boolean
}

export const DEFAULTS: CommentSettings = {
  authorName: '',
  showResolved: true,
  showArchived: false,
  highlightOpacity: 0.3,
  compatCheckDismissedFor: '',
  compatCheckCache: null,
  authorNamePromptSeen: false,
  debugMode: false,
}

/** The localStorage key that holds the settings. It starts with the plugin's manifest id. */
export const SETTINGS_STORAGE_KEY = 'markdown-comments.markdown-comments/settings'

export class CommentsSettingTab extends SettingTab {
  private settings: PluginSettingsLike
  private getCompatStatus: () => CompatCheckStatus | null

  get name() { return 'Markdown Comments' }

  constructor(settings: PluginSettingsLike, getCompatStatus: () => CompatCheckStatus | null = () => null) {
    super()
    this.settings = settings
    this.getCompatStatus = getCompatStatus
  }

  onshow() {
    this.containerEl.innerHTML = ''
    this.addSettingTitle('Markdown Comments')

    this.addSetting(item => {
      item.addName('Author name')
      item.addDescription('Shown as the author of comments you create')
      item.addText((input: HTMLInputElement) => {
        input.value = (this.settings.get('authorName') as string) || ''
        input.onchange = () => this.settings.set('authorName', input.value)
      })
    })

    this.addSetting(item => {
      item.addName('Show resolved comments')
      item.addCheckbox((input: HTMLInputElement) => {
        input.checked = this.settings.get('showResolved') as boolean
        input.onchange = () => this.settings.set('showResolved', input.checked)
      })
    })

    this.addSetting(item => {
      item.addName('Show archived comments')
      item.addCheckbox((input: HTMLInputElement) => {
        input.checked = this.settings.get('showArchived') as boolean
        input.onchange = () => this.settings.set('showArchived', input.checked)
      })
    })

    this.addSetting(item => {
      item.addName('Highlight opacity')
      item.addDescription('Background highlight opacity (0-1)')
      item.addText((input: HTMLInputElement) => {
        input.value = String(this.settings.get('highlightOpacity') as number)
        input.type = 'number'
        input.min = '0'
        input.max = '1'
        input.step = '0.1'
        input.onchange = () => {
          const val = Math.max(0, Math.min(1, Number(input.value) || 0.3))
          input.value = String(val)
          this.settings.set('highlightOpacity', val)
        }
      })
    })

    // Debug log section
    this.addSettingTitle('Debug')

    this.addSetting(item => {
      item.addName('Debug mode')
      item.addDescription('Enables developer-only tools (e.g. fixture extraction)')
      item.addCheckbox((input: HTMLInputElement) => {
        input.checked = this.settings.get('debugMode') as boolean
        input.onchange = () => {
          this.settings.set('debugMode', input.checked)
          // Re-render so gated controls (fixture extractor) appear/disappear
          // immediately without requiring a settings tab close/reopen.
          this.onshow()
        }
      })
    })

    if (this.settings.get('debugMode')) {
      // Compat check status from this session's latest run. Hidden until the
      // first run finishes. When the run reused the result saved for these
      // versions, the row shows that result and the time it was checked.
      const compat = this.getCompatStatus()
      if (compat) {
        this.addSetting(item => {
          const ageSuffix = ` (checked ${formatRelativeTime(compat.timestamp)})`
          const label = compat.outcome === 'warn'
            ? `Compatibility: ⚠️ warnings on Typora ${compat.typoraVersion}${ageSuffix}`
            : compat.outcome === 'inconclusive'
            ? `Compatibility: could not be verified on Typora ${compat.typoraVersion}${ageSuffix}`
            : `Compatibility: ✓ checks pass on Typora ${compat.typoraVersion}${ageSuffix}`
          item.addName(label)
        })
      }

      let textarea: HTMLTextAreaElement | null = null
      this.addSetting(item => {
        item.addName('Debug log')
        item.addButton((btn: HTMLButtonElement) => {
          btn.textContent = 'Show log'
          btn.dataset.tcAction = 'show-log'
          btn.onclick = () => {
            if (textarea) {
              textarea.remove()
              textarea = null
              btn.textContent = 'Show log'
              return
            }
            textarea = document.createElement('textarea')
            textarea.readOnly = true
            textarea.style.cssText = 'width:100%;height:200px;font:11px monospace;background:#1a1a1a;color:#ccc;border:1px solid #333;padding:8px;resize:vertical;box-sizing:border-box;margin-top:8px'
            textarea.value = getEntries().join('\n') || '(no log entries)'
            this.containerEl.appendChild(textarea)
            btn.textContent = 'Hide log'
            textarea.scrollTop = textarea.scrollHeight
          }
        })
      })
      this.addSetting(item => {
        item.addName('Extract Typora fixtures')
        item.addDescription('Capture API responses for the open document as JSON')
        item.addButton((btn: HTMLButtonElement) => {
          btn.textContent = 'Extract fixtures'
          btn.onclick = async () => {
            const writingArea = document.getElementById('write')
            if (!writingArea) {
              showShortNotice('No #write element — open a document first')
              return
            }
            try {
              const fixtures = extractFixtures(writingArea)
              if (fixtures.length === 0) {
                showShortNotice('No [mdtype][cid] blocks found to extract')
                return
              }
              await downloadFixtures(fixtures, getTyporaVersion())
              showShortNotice(`Fixtures extracted for ${fixtures.length} blocks`)
            } catch (e) {
              const msg = e instanceof Error ? e.message : String(e)
              showShortNotice(`Fixture extraction failed: ${msg}`)
            }
          }
        })
      })
    }
  }

  /**
   * Open the in-tab debug log textarea programmatically. Called from the
   * compat-check warning notice's "Details" button so the user lands on
   * the per-check failure log directly.
   */
  openDebugLog(): void {
    // Open the plugin settings tab if there's a framework hook; otherwise
    // re-render whatever container we have. The framework's SettingTab
    // doesn't expose a navigation API, so this is best-effort.
    try { (this as unknown as { open?: () => void }).open?.() } catch { /* ignore */ }
    this.onshow()
    // Click the "Show log" button after onshow rebuilds the DOM. Selected
    // via a stable data-attribute (not text content) so the lookup is
    // robust against label changes / i18n.
    const showLog = this.containerEl.querySelector<HTMLButtonElement>('button[data-tc-action="show-log"]')
    showLog?.click()
  }
}

export function clampOpacity(val: unknown): number {
  const n = Number(val)
  return isNaN(n) ? 0.3 : Math.max(0, Math.min(1, n))
}

/**
 * Format `epochMs` as a short, human-readable relative duration:
 * `"just now"`, `"5m ago"`, `"3h ago"`, `"2d ago"`. Used by the
 * compatibility-check status row in the settings tab.
 */
function formatRelativeTime(epochMs: number): string {
  const secs = Math.max(0, Math.floor((Date.now() - epochMs) / 1000))
  if (secs < 60) return 'just now'
  const mins = Math.floor(secs / 60)
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}