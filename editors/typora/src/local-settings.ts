// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { PluginSettings } from '@typora-community-plugin/core'
import type { App, PluginManifest } from '@typora-community-plugin/core'
import type { PluginSettingsLike } from './types'
import { log } from './debug-log'

/** The layout version of the stored entry. */
const STORAGE_VERSION = 1

type Listener = (key: string, value: unknown) => void

/**
 * Plugin settings kept in localStorage as one JSON entry, `{ "version": 1, "settings": {...} }`,
 * which holds only the values that were set.
 *
 * The community plugin framework's `PluginSettings` saves its file through a shell command on
 * macOS, and Typora asks the user to allow each one. localStorage needs no shell command. It
 * belongs to Typora's web view, so these settings are per machine and every vault and window
 * shares them, where the framework's file can be per vault.
 *
 * `get` and `set` behave as the framework's do. A stored value wins over its default, and `set`
 * ignores a value that `get` already returns, so it neither saves nor calls listeners.
 *
 * Each window has its own instance on the one entry. A save writes only the values that this
 * instance set over the entry as it is stored, so it keeps what other windows saved. When another
 * window saves, the window's `storage` event updates this instance and calls its listeners.
 */
export class LocalStorageSettings implements PluginSettingsLike {
  private readonly storageKey: string
  private readonly defaults: Record<string, unknown> = {}
  private values: Record<string, unknown> = {}
  private readonly listeners: Record<string, Listener[]> = {}
  /** The keys that this instance set and has not saved yet. */
  private readonly unsaved = new Set<string>()
  private saveFailureLogged = false

  /**
   * @param storageKey the localStorage key of the entry
   * @param migrate returns the settings to start from when no entry exists. Its result is saved
   *   as the entry, so it runs on the first load only. If it throws, the settings start from
   *   defaults and the next load runs it again.
   */
  constructor(storageKey: string, migrate: () => Record<string, unknown>) {
    this.storageKey = storageKey
    window.addEventListener('storage', this.onStorage)

    let text: string | null
    try {
      text = localStorage.getItem(storageKey)
    } catch (e) {
      log(`settings: could not read localStorage, starting from defaults: ${errorMessage(e)}`)
      return
    }

    if (text !== null) {
      const stored = parseEntry(text)
      if (stored) {
        this.values = stored
      } else {
        log('settings: the stored settings are corrupt, starting from defaults')
      }
      return
    }

    try {
      this.values = migrate()
    } catch (e) {
      log(`settings: could not read the earlier settings, starting from defaults: ${errorMessage(e)}`)
      return
    }
    this.save()
  }

  setDefault(defaults: Record<string, unknown>): void {
    Object.assign(this.defaults, defaults)
  }

  get(key: string): unknown {
    return Object.prototype.hasOwnProperty.call(this.values, key) ? this.values[key] : this.defaults[key]
  }

  set(key: string, value: unknown): void {
    if (this.get(key) === value) return
    this.values[key] = value
    this.unsaved.add(key)
    this.save()
    this.notify(key, value)
  }

  onChange(key: string, listener: Listener): () => void {
    ;(this.listeners[key] ??= []).push(listener)
    return () => { this.listeners[key] = this.listeners[key].filter(fn => fn !== listener) }
  }

  /** Stops following the changes that other windows save. The plugin calls it on unload. */
  dispose(): void {
    window.removeEventListener('storage', this.onStorage)
  }

  /**
   * Writes the values that this instance set over the entry as it is stored, so that a value
   * another window saved since this one loaded is kept. If the entry is missing or not valid, it
   * writes every value this instance holds. If localStorage refuses, for example because it is
   * full, the values stay in memory for this session, the next save that succeeds writes them,
   * and the first failure is logged.
   */
  private save(): void {
    const settings = Object.assign({}, this.readStored() ?? this.values)
    this.unsaved.forEach(key => { settings[key] = this.values[key] })
    try {
      localStorage.setItem(this.storageKey, JSON.stringify({ version: STORAGE_VERSION, settings }))
    } catch (e) {
      if (this.saveFailureLogged) return
      this.saveFailureLogged = true
      log(`settings: could not save to localStorage, changes last until the plugin reloads: ${errorMessage(e)}`)
      return
    }
    this.unsaved.clear()
  }

  /** Returns the settings of the stored entry, or null if it is missing, not valid or unreadable. */
  private readStored(): Record<string, unknown> | null {
    try {
      const text = localStorage.getItem(this.storageKey)
      return text === null ? null : parseEntry(text)
    } catch {
      return null
    }
  }

  /**
   * Takes the values that another window saved, except for the keys that this instance set and
   * has not saved yet, and calls the listeners of each key whose value changed. An entry that is
   * missing or not valid changes nothing.
   */
  private readonly onStorage = (event: StorageEvent): void => {
    if (event.key !== this.storageKey) return
    const stored = this.readStored()
    if (!stored) return
    const changed: string[] = []
    const keys = new Set(Object.keys(this.values))
    Object.keys(stored).forEach(key => keys.add(key))
    keys.forEach(key => {
      if (this.unsaved.has(key)) return
      const before = this.get(key)
      if (Object.prototype.hasOwnProperty.call(stored, key)) {
        this.values[key] = stored[key]
      } else {
        delete this.values[key]
      }
      if (!sameValue(before, this.get(key))) changed.push(key)
    })
    changed.forEach(key => this.notify(key, this.get(key)))
  }

  /** As in the framework, a listener that throws does not stop the others. */
  private notify(key: string, value: unknown): void {
    ;(this.listeners[key] || []).forEach(listener => {
      try {
        listener(key, value)
      } catch (e) {
        log(`settings: a listener for ${key} threw: ${errorMessage(e)}`)
      }
    })
  }
}

/**
 * Reads the settings file that earlier versions saved through the framework's `PluginSettings`,
 * and returns the listed keys that it holds. Constructing `PluginSettings` reads the file
 * synchronously. Nothing here sets a value or adds a default, so the save listener that the
 * framework's constructor adds never runs. A missing or unreadable file gives an empty result,
 * because the framework's load then falls back to no settings.
 */
export function readFrameworkSettings(app: App, manifest: PluginManifest, keys: string[]): Record<string, unknown> {
  // Version 1 is the version that earlier releases registered, so no framework migration runs.
  const file = new PluginSettings<Record<string, unknown>>(app, manifest, { version: 1 })
  const settings: Record<string, unknown> = {}
  keys.forEach(key => {
    const value = file.get(key)
    if (value !== undefined) settings[key] = value
  })
  return settings
}

/** Returns the settings of a stored entry, or null if the entry is not a valid one. */
function parseEntry(text: string): Record<string, unknown> | null {
  let entry: unknown
  try {
    entry = JSON.parse(text)
  } catch {
    return null
  }
  if (isRecord(entry) && typeof entry.version === 'number' && isRecord(entry.settings)) {
    return entry.settings
  }
  return null
}

/** Compares two settings values. They are stored as JSON, so an equal object is the same value. */
function sameValue(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}
