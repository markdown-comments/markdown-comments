// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { LocalStorageSettings, readFrameworkSettings } from '../../src/local-settings'
import { DEFAULTS } from '../../src/settings'
import { getEntries } from '../../src/debug-log'
import { PluginSettings, fs, mockConfigFiles } from '../__mocks__/typora-core'

const KEY = 'test.plugin/settings'
const DEFAULT_VALUES = { authorName: '', showResolved: true, highlightOpacity: 0.3 }

/** The parsed entry under KEY, or null when there is none. */
function stored(): unknown {
  const text = localStorage.getItem(KEY)
  return text === null ? null : JSON.parse(text)
}

function storeEntry(settings: Record<string, unknown>): void {
  localStorage.setItem(KEY, JSON.stringify({ version: 1, settings }))
}

/** The instances that create() made, so that each test removes their storage listeners. */
const created: LocalStorageSettings[] = []

/** Creates settings with DEFAULT_VALUES, as the plugin does at load. */
function create(migrate: () => Record<string, unknown> = () => ({})): LocalStorageSettings {
  const settings = new LocalStorageSettings(KEY, migrate)
  settings.setDefault(DEFAULT_VALUES)
  created.push(settings)
  return settings
}

function logCount(text: string): number {
  return getEntries().filter(e => e.includes(text)).length
}

/**
 * Gives the test an empty happy-dom localStorage. Node defines a global localStorage of its
 * own, which is undefined unless Node runs with --localstorage-file, and vitest keeps that
 * global instead of happy-dom's.
 */
function installLocalStorage(): void {
  vi.stubGlobal('localStorage', new Storage())
}

describe('LocalStorageSettings', () => {
  beforeEach(() => {
    installLocalStorage()
  })

  afterEach(() => {
    created.splice(0).forEach(settings => settings.dispose())
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('returns the defaults when nothing is set, and adding defaults neither saves nor calls listeners', () => {
    const settings = new LocalStorageSettings(KEY, () => ({}))
    const setItem = vi.spyOn(localStorage, 'setItem')
    const listener = vi.fn()
    settings.onChange('showResolved', listener)

    settings.setDefault(DEFAULT_VALUES)

    expect(settings.get('authorName')).toBe('')
    expect(settings.get('showResolved')).toBe(true)
    expect(settings.get('highlightOpacity')).toBe(0.3)
    expect(setItem).not.toHaveBeenCalled()
    expect(listener).not.toHaveBeenCalled()
  })

  it('saves a set value as a versioned entry that holds only the values that were set', () => {
    const settings = create()

    settings.set('authorName', 'Test Author')

    expect(settings.get('authorName')).toBe('Test Author')
    expect(stored()).toEqual({ version: 1, settings: { authorName: 'Test Author' } })
  })

  it('ignores a set to the value that get already returns, so it neither saves nor calls listeners', () => {
    const settings = create()
    const setItem = vi.spyOn(localStorage, 'setItem')
    const listener = vi.fn()
    settings.onChange('showResolved', listener)
    settings.onChange('authorName', listener)

    settings.set('showResolved', true)
    expect(setItem).not.toHaveBeenCalled()
    expect(listener).not.toHaveBeenCalled()

    settings.set('authorName', 'Test Author')
    settings.set('authorName', 'Test Author')
    expect(setItem).toHaveBeenCalledOnce()
    expect(listener).toHaveBeenCalledOnce()
    expect(listener).toHaveBeenCalledWith('authorName', 'Test Author')
  })

  it('saves a change back to the default value when a stored value differs from it', () => {
    storeEntry({ showResolved: false })
    const settings = create()

    settings.set('showResolved', true)

    expect(settings.get('showResolved')).toBe(true)
    expect(stored()).toEqual({ version: 1, settings: { showResolved: true } })
  })

  it('calls a listener only for its own key, and no longer after it unsubscribes', () => {
    const settings = create()
    const resolved = vi.fn()
    const archived = vi.fn()
    const unsubscribe = settings.onChange('showResolved', resolved)
    settings.onChange('showArchived', archived)

    settings.set('showResolved', false)
    expect(resolved).toHaveBeenCalledWith('showResolved', false)
    expect(archived).not.toHaveBeenCalled()

    unsubscribe()
    settings.set('showResolved', true)
    expect(resolved).toHaveBeenCalledOnce()
  })

  it('reads stored values over the defaults and keeps stored keys that it does not know', () => {
    storeEntry({ authorName: 'Test Author', laterKey: 'kept' })
    const migrate = vi.fn(() => ({}))
    const settings = create(migrate)

    expect(migrate).not.toHaveBeenCalled()
    expect(settings.get('authorName')).toBe('Test Author')
    expect(settings.get('showResolved')).toBe(true)

    settings.set('showResolved', false)
    expect(stored()).toEqual({
      version: 1,
      settings: { authorName: 'Test Author', laterKey: 'kept', showResolved: false },
    })
  })

  it('starts from the migrated settings when nothing is stored, saves them, and does not migrate again', () => {
    const migrate = vi.fn(() => ({ authorName: 'Test Author', highlightOpacity: 0.7 }))
    const first = create(migrate)

    expect(migrate).toHaveBeenCalledOnce()
    expect(first.get('authorName')).toBe('Test Author')
    expect(first.get('highlightOpacity')).toBe(0.7)
    expect(stored()).toEqual({ version: 1, settings: { authorName: 'Test Author', highlightOpacity: 0.7 } })

    const again = vi.fn(() => ({ authorName: 'Other Author' }))
    const second = create(again)
    expect(again).not.toHaveBeenCalled()
    expect(second.get('authorName')).toBe('Test Author')
  })

  it('saves an empty entry when the migration finds nothing, so that later loads skip it', () => {
    create(() => ({}))
    expect(stored()).toEqual({ version: 1, settings: {} })

    const again = vi.fn(() => ({ authorName: 'Test Author' }))
    const settings = create(again)
    expect(again).not.toHaveBeenCalled()
    expect(settings.get('authorName')).toBe('')
  })

  it('starts from defaults and saves nothing when the migration throws, so that the next load tries again', () => {
    const settings = create(() => { throw new Error('framework file unavailable') })

    expect(settings.get('authorName')).toBe('')
    expect(stored()).toBeNull()
    expect(logCount('framework file unavailable')).toBe(1)

    const retry = create(() => ({ authorName: 'Test Author' }))
    expect(retry.get('authorName')).toBe('Test Author')
  })

  it.each([
    ['text that is not JSON', '{"version":1,"settings":'],
    ['a JSON array', '[]'],
    ['JSON null', 'null'],
    ['a JSON string', '"text"'],
    ['an entry without a version', '{"settings":{"authorName":"Test Author"}}'],
    ['an entry without settings', '{"version":1}'],
    ['an entry whose settings are an array', '{"version":1,"settings":["Test Author"]}'],
    ['an entry whose settings are null', '{"version":1,"settings":null}'],
  ])('starts from defaults without throwing or migrating when the stored entry is %s', (_name, text) => {
    localStorage.setItem(KEY, text)
    const before = logCount('the stored settings are corrupt')
    const migrate = vi.fn(() => ({ authorName: 'Migrated Author' }))

    const settings = create(migrate)

    expect(settings.get('authorName')).toBe('')
    expect(settings.get('showResolved')).toBe(true)
    expect(migrate).not.toHaveBeenCalled()
    expect(logCount('the stored settings are corrupt')).toBe(before + 1)
    // Loading does not rewrite the entry.
    expect(localStorage.getItem(KEY)).toBe(text)
  })

  it('replaces a corrupt entry with a valid one on the next change', () => {
    localStorage.setItem(KEY, '{"version":1,"settings":')
    const settings = create()

    settings.set('authorName', 'Test Author')

    expect(stored()).toEqual({ version: 1, settings: { authorName: 'Test Author' } })
  })

  it('starts from defaults without migrating when localStorage cannot be read', () => {
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw new Error('storage read refused') })
    const migrate = vi.fn(() => ({ authorName: 'Migrated Author' }))

    const settings = create(migrate)

    expect(settings.get('authorName')).toBe('')
    expect(migrate).not.toHaveBeenCalled()
    expect(logCount('storage read refused')).toBe(1)
  })

  it('keeps changes in memory, still calls listeners, and logs once when localStorage refuses to save', () => {
    const settings = create()
    const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('storage full during a change', 'QuotaExceededError')
    })
    const listener = vi.fn()
    settings.onChange('highlightOpacity', listener)

    expect(() => settings.set('authorName', 'Test Author')).not.toThrow()
    expect(() => settings.set('highlightOpacity', 0.8)).not.toThrow()

    expect(settings.get('authorName')).toBe('Test Author')
    expect(settings.get('highlightOpacity')).toBe(0.8)
    expect(listener).toHaveBeenCalledWith('highlightOpacity', 0.8)
    expect(setItem).toHaveBeenCalledTimes(2)
    expect(logCount('storage full during a change')).toBe(1)
    // The entry from the first load is unchanged.
    setItem.mockRestore()
    expect(stored()).toEqual({ version: 1, settings: {} })
  })

  it('keeps the migrated settings in memory when localStorage refuses to save them', () => {
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('storage full during the migration', 'QuotaExceededError')
    })

    const settings = create(() => ({ authorName: 'Test Author' }))
    settings.set('showResolved', false)

    expect(settings.get('authorName')).toBe('Test Author')
    expect(settings.get('showResolved')).toBe(false)
    expect(logCount('storage full during the migration')).toBe(1)
  })

  it('saves the value and calls the other listeners when a listener throws', () => {
    const settings = create()
    const other = vi.fn()
    settings.onChange('showArchived', () => { throw new Error('listener failed') })
    settings.onChange('showArchived', other)

    expect(() => settings.set('showArchived', true)).not.toThrow()

    expect(other).toHaveBeenCalledWith('showArchived', true)
    expect(stored()).toEqual({ version: 1, settings: { showArchived: true } })
    expect(logCount('listener failed')).toBe(1)
  })

  describe('with a second window on the same entry', () => {
    /** Tells the window that another window saved, because happy-dom's Storage sends no storage event. */
    function announceSave(key = KEY): void {
      window.dispatchEvent(new StorageEvent('storage', { key, storageArea: localStorage }))
    }

    function refuseNextSave(): void {
      vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => {
        throw new DOMException('storage full for one save', 'QuotaExceededError')
      })
    }

    it('keeps the values that the other window saved when it saves its own', () => {
      const first = create()
      const second = create()

      first.set('authorName', 'Test Author')
      second.set('showResolved', false)
      first.set('highlightOpacity', 0.7)

      expect(stored()).toEqual({
        version: 1,
        settings: { authorName: 'Test Author', showResolved: false, highlightOpacity: 0.7 },
      })
      const restarted = create()
      expect(restarted.get('authorName')).toBe('Test Author')
      expect(restarted.get('showResolved')).toBe(false)
    })

    it('writes a value whose save was refused on its next save, over what the other window saved', () => {
      const first = create()
      const second = create()

      refuseNextSave()
      first.set('authorName', 'Test Author')
      expect(stored()).toEqual({ version: 1, settings: {} })
      second.set('showResolved', false)
      first.set('highlightOpacity', 0.7)

      expect(stored()).toEqual({
        version: 1,
        settings: { authorName: 'Test Author', showResolved: false, highlightOpacity: 0.7 },
      })
    })

    it('takes the values that the other window saved, and calls the listeners only for the keys that changed', () => {
      storeEntry({ highlightOpacity: 0.7, compatCheckCache: { for: '1.9.4/0.99.0', outcome: 'pass' } })
      const first = create()
      const second = create()
      const listener = vi.fn()
      ;['authorName', 'showResolved', 'highlightOpacity', 'compatCheckCache'].forEach(key => first.onChange(key, listener))

      second.set('authorName', 'Other Author')
      second.set('showResolved', false)
      // An event for another key changes nothing.
      announceSave('other.plugin/settings')
      expect(first.get('authorName')).toBe('')

      announceSave()

      expect(first.get('authorName')).toBe('Other Author')
      expect(first.get('showResolved')).toBe(false)
      expect(first.get('highlightOpacity')).toBe(0.7)
      expect(listener).toHaveBeenCalledTimes(2)
      expect(listener).toHaveBeenCalledWith('authorName', 'Other Author')
      expect(listener).toHaveBeenCalledWith('showResolved', false)

      // A corrupt entry changes nothing either.
      localStorage.setItem(KEY, '{"version":1,"settings":')
      announceSave()
      expect(first.get('authorName')).toBe('Other Author')
      expect(listener).toHaveBeenCalledTimes(2)
    })

    it('keeps a value that it set and has not saved yet when the other window saves', () => {
      const first = create()
      const second = create()
      refuseNextSave()
      first.set('authorName', 'Test Author')

      second.set('authorName', 'Other Author')
      second.set('showResolved', false)
      announceSave()

      expect(first.get('authorName')).toBe('Test Author')
      expect(first.get('showResolved')).toBe(false)

      first.set('highlightOpacity', 0.7)
      expect(stored()).toEqual({
        version: 1,
        settings: { authorName: 'Test Author', showResolved: false, highlightOpacity: 0.7 },
      })
    })
  })
})

describe('readFrameworkSettings', () => {
  const APP = {}
  const MANIFEST = { id: 'markdown-comments.markdown-comments' }
  const DATA_FILE = 'data/markdown-comments.markdown-comments'
  const KNOWN_KEYS = Object.keys(DEFAULTS)

  beforeEach(() => {
    vi.useFakeTimers()
    mockConfigFiles.clear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    mockConfigFiles.clear()
  })

  it('returns every known key that the file holds, including false, zero and empty values', () => {
    const saved = {
      authorName: '',
      showResolved: false,
      showArchived: true,
      highlightOpacity: 0,
      compatCheckDismissedFor: '1.14.18/1.0.0',
      authorNamePromptSeen: true,
      debugMode: false,
    }
    mockConfigFiles.set(DATA_FILE, { version: 1, settings: saved })

    expect(readFrameworkSettings(APP, MANIFEST, KNOWN_KEYS)).toEqual(saved)
  })

  it('leaves out the compatibility results that earlier versions saved, and keys it was not asked for', () => {
    mockConfigFiles.set(DATA_FILE, {
      version: 1,
      settings: {
        authorName: 'Test Author',
        compatCheckVersion: '1.14.18',
        compatCheckPluginVersion: '0.3.1',
        compatCheckResult: 'warn',
        compatCheckTimestamp: 1,
        compatCheckDismissed: true,
        unrelated: 'x',
      },
    })

    expect(readFrameworkSettings(APP, MANIFEST, KNOWN_KEYS)).toEqual({ authorName: 'Test Author' })
  })

  it('returns no settings when there is no file', () => {
    expect(readFrameworkSettings(APP, MANIFEST, KNOWN_KEYS)).toEqual({})
  })

  it('reads the file without saving it', () => {
    mockConfigFiles.set(DATA_FILE, { version: 1, settings: { authorName: 'Test Author' } })
    const file = JSON.parse(JSON.stringify(mockConfigFiles.get(DATA_FILE)))
    const save = vi.spyOn(PluginSettings.prototype, 'save')
    const writeText = vi.spyOn(fs, 'writeText')

    readFrameworkSettings(APP, MANIFEST, KNOWN_KEYS)
    vi.advanceTimersByTime(1000)

    expect(save).not.toHaveBeenCalled()
    expect(writeText).not.toHaveBeenCalled()
    expect(mockConfigFiles.get(DATA_FILE)).toEqual(file)
  })
})
