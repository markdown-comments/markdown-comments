// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest'
import { DEFAULTS, CommentsSettingTab, clampOpacity } from '../../src/settings'
import type { CompatCheckStatus } from '../../src/compat-check'
import { PluginSettings } from '../../test/__mocks__/typora-core'

describe('settings', () => {
  describe('DEFAULTS', () => {
    it('has correct default values', () => {
      expect(DEFAULTS).toEqual({
        authorName: '',
        showResolved: true,
        showArchived: false,
        highlightOpacity: 0.3,
        compatCheckDismissedFor: '',
        compatCheckCache: null,
        authorNamePromptSeen: false,
        debugMode: false,
      })
    })
  })

  describe('PluginSettings mock', () => {
    let settings: PluginSettings

    beforeEach(() => {
      settings = new PluginSettings()
      settings.setDefault(DEFAULTS)
    })

    it('returns defaults via get()', () => {
      expect(settings.get('authorName')).toBe('')
      expect(settings.get('showResolved')).toBe(true)
      expect(settings.get('showArchived')).toBe(false)
      expect(settings.get('highlightOpacity')).toBe(0.3)
    })

    it('set() updates value', () => {
      settings.set('authorName', 'alice')
      expect(settings.get('authorName')).toBe('alice')
    })

    it('set() fires onChange listener', () => {
      const calls: any[] = []
      settings.onChange('showResolved', (key, val) => calls.push({ key, val }))
      settings.set('showResolved', false)
      expect(calls).toEqual([{ key: 'showResolved', val: false }])
    })

    it('onChange fires only for matching key', () => {
      const calls: string[] = []
      settings.onChange('showResolved', () => calls.push('showResolved'))
      settings.onChange('showArchived', () => calls.push('showArchived'))
      settings.set('showResolved', false)
      expect(calls).toEqual(['showResolved'])
    })
  })

  describe('CommentsSettingTab', () => {
    let settings: PluginSettings
    let tab: CommentsSettingTab

    beforeEach(() => {
      settings = new PluginSettings()
      settings.setDefault(DEFAULTS)
      tab = new CommentsSettingTab(settings)
    })

    it('has a containerEl', () => {
      expect(tab.containerEl).toBeInstanceOf(HTMLElement)
    })

    it('onshow populates containerEl (calls addSettingTitle + 4x addSetting)', () => {
      // The mock addSettingTitle/addSetting are no-ops, but we can verify onshow runs without error
      expect(() => tab.onshow()).not.toThrow()
    })

    it('onshow renders a Debug section with a Debug mode checkbox', () => {
      tab.onshow()
      const recorded = (tab as unknown as { recorded: any }).recorded
      expect(recorded.titles).toContain('Debug')
      // Find the Debug mode entry by name and verify a checkbox exists
      const debugModeEntry = recorded.settings.find((s: any) => s.name === 'Debug mode')
      expect(debugModeEntry).toBeDefined()
      expect(debugModeEntry.checkboxes.length).toBe(1)
      expect(debugModeEntry.checkboxes[0].checked).toBe(false) // default
    })

    it('does NOT render the fixture extractor button when debugMode is false', () => {
      tab.onshow()
      const recorded = (tab as unknown as { recorded: any }).recorded
      const extractorEntry = recorded.settings.find((s: any) => s.name === 'Extract Typora fixtures')
      expect(extractorEntry).toBeUndefined()
    })

    it('renders the fixture extractor button when debugMode is true', () => {
      settings.set('debugMode', true)
      tab.onshow()
      const recorded = (tab as unknown as { recorded: any }).recorded
      const extractorEntry = recorded.settings.find((s: any) => s.name === 'Extract Typora fixtures')
      expect(extractorEntry).toBeDefined()
      expect(extractorEntry.buttons.length).toBe(1)
      expect(extractorEntry.buttons[0].textContent).toBe('Extract fixtures')
    })

    it('toggling debugMode re-renders the tab so the extractor button appears', () => {
      tab.onshow()
      const recorded = (tab as unknown as { recorded: any }).recorded
      // Find the Debug mode checkbox and trigger its onchange
      const debugModeEntry = recorded.settings.find((s: any) => s.name === 'Debug mode')!
      const checkbox = debugModeEntry.checkboxes[0]
      checkbox.checked = true
      checkbox.onchange?.(new Event('change'))
      // Setting now true, and onshow was re-called, so the recorded log
      // includes a second pass with the extractor entry.
      const extractorEntries = recorded.settings.filter((s: any) => s.name === 'Extract Typora fixtures')
      expect(extractorEntries.length).toBeGreaterThan(0)
    })

    /** Renders the tab and returns the names of the compatibility rows that this render added. */
    function compatRows(target: CommentsSettingTab): string[] {
      const { recorded } = target as unknown as { recorded: { settings: Array<{ name?: string }> } }
      const before = recorded.settings.length
      target.onshow()
      return recorded.settings
        .slice(before)
        .map(s => s.name ?? '')
        .filter(name => name.startsWith('Compatibility:'))
    }

    function statusOf(outcome: CompatCheckStatus['outcome'], typoraVersion: string, timestamp = Date.now()): CompatCheckStatus {
      return { typoraVersion, pluginVersion: '0.3.1', outcome, timestamp }
    }

    it('does not render compat status row when no check has run', () => {
      settings.set('debugMode', true)
      expect(compatRows(tab)).toEqual([])
    })

    it('does not render a compat status row from results that earlier versions saved', () => {
      settings.set('debugMode', true)
      settings.set('compatCheckVersion', '1.9.4')
      settings.set('compatCheckResult', 'warn')
      settings.set('compatCheckTimestamp', Date.now())
      expect(compatRows(tab)).toEqual([])
    })

    it('renders compat status row with pass label for a passing run', () => {
      settings.set('debugMode', true)
      tab = new CommentsSettingTab(settings, () => statusOf('pass', '1.9.4'))
      const [row] = compatRows(tab)
      expect(row).toContain('✓')
      expect(row).toContain('1.9.4')
    })

    it('renders compat status row with warn label for a run that found a failure', () => {
      settings.set('debugMode', true)
      tab = new CommentsSettingTab(settings, () => statusOf('warn', '1.10.0'))
      const [row] = compatRows(tab)
      expect(row).toContain('⚠️')
      expect(row).toContain('1.10.0')
    })

    it('compat status row includes a relative timestamp', () => {
      settings.set('debugMode', true)
      tab = new CommentsSettingTab(settings, () => statusOf('pass', '1.9.4', Date.now() - 5 * 60 * 1000)) // 5 minutes ago
      const [row] = compatRows(tab)
      expect(row).toMatch(/\(checked .+ ago\)/)
    })

    it('shows the latest run each time the tab is opened', () => {
      settings.set('debugMode', true)
      let current: CompatCheckStatus | null = null
      tab = new CommentsSettingTab(settings, () => current)
      expect(compatRows(tab)).toEqual([])

      current = statusOf('inconclusive', '1.9.4')
      expect(compatRows(tab)).toEqual([expect.stringContaining('could not be verified on Typora 1.9.4')])

      current = statusOf('pass', '1.9.4')
      expect(compatRows(tab)).toEqual([expect.stringContaining('checks pass on Typora 1.9.4')])
    })

    it('Debug log button has the data-tc-action attribute used by openDebugLog', () => {
      settings.set('debugMode', true)
      tab.onshow()
      const recorded = (tab as unknown as { recorded: any }).recorded
      const debugLogEntry = recorded.settings.find((s: any) => s.name === 'Debug log')
      expect(debugLogEntry).toBeDefined()
      expect(debugLogEntry.buttons[0].dataset.tcAction).toBe('show-log')
    })

    it('openDebugLog clicks the Show-log button', () => {
      settings.set('debugMode', true)
      tab.onshow()

      tab.openDebugLog()
      // After click, the button text toggles to 'Hide log' (the click
      // handler creates the textarea and updates the label).
      expect(tab.containerEl.querySelector('textarea')).not.toBeNull()
      expect(tab.containerEl.querySelector('button[data-tc-action="show-log"]')?.textContent).toBe('Hide log')
    })
  })

  describe('clampOpacity', () => {
    it('clamps values above 1', () => {
      expect(clampOpacity(1.5)).toBe(1)
    })

    it('clamps values below 0', () => {
      expect(clampOpacity(-0.5)).toBe(0)
    })

    it('passes through valid values', () => {
      expect(clampOpacity(0.5)).toBe(0.5)
    })

    it('defaults NaN to 0.3', () => {
      expect(clampOpacity('abc')).toBe(0.3)
      expect(clampOpacity(undefined)).toBe(0.3)
    })

    it('treats null as 0', () => {
      expect(clampOpacity(null)).toBe(0)
    })

    it('handles zero', () => {
      expect(clampOpacity(0)).toBe(0)
    })
  })
})