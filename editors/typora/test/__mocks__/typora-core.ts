// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

export class PostProcessor {
  process(_el: HTMLElement): void {
    throw new Error('Not implemented')
  }
}

export class SettingTab {
  containerEl = document.createElement('div')
  // Records calls so tests can introspect what the tab built. The mock
  // invokes the build callback with a recording `item` whose `addName`,
  // `addDescription`, `addText`, `addCheckbox`, `addButton` methods all
  // create real DOM nodes so click handlers etc. are testable.
  recorded: { titles: string[]; settings: Array<{ name?: string; buttons: HTMLButtonElement[]; checkboxes: HTMLInputElement[]; texts: HTMLInputElement[] }> } = { titles: [], settings: [] }
  addSettingTitle(text: string): void { this.recorded.titles.push(text) }
  addSetting(build: (item: any) => void): void {
    const container = this.containerEl
    const entry: { name?: string; buttons: HTMLButtonElement[]; checkboxes: HTMLInputElement[]; texts: HTMLInputElement[] } = {
      buttons: [], checkboxes: [], texts: []
    }
    const item = {
      addName(name: string) { entry.name = name },
      addDescription(_d: string) { /* no-op */ },
      addCheckbox(fn: (input: HTMLInputElement) => void) {
        const el = document.createElement('input'); el.type = 'checkbox'
        fn(el); entry.checkboxes.push(el)
      },
      addText(fn: (input: HTMLInputElement) => void) {
        const el = document.createElement('input'); el.type = 'text'
        fn(el); entry.texts.push(el)
      },
      addButton(fn: (btn: HTMLButtonElement) => void) {
        const btn = document.createElement('button')
        fn(btn); entry.buttons.push(btn); container.appendChild(btn)
      },
    }
    try { build(item) } catch { /* let test surface */ }
    this.recorded.settings.push(entry)
  }
}

/**
 * Stands in for the framework's config directory. Keys are what `readConfigJson` and
 * `writeConfigJson` take, a path without `.json` such as `data/<manifest.id>`. Seed it
 * before a load to simulate settings saved by an earlier session, and read it after a save.
 */
export const mockConfigFiles = new Map<string, { version: number; settings: Record<string, any> }>()

/**
 * Stands in for the framework's `fs`. The framework saves a settings file with
 * `fs.writeText`, which runs a shell command on macOS, so tests spy on it to show that
 * nothing writes one. This one writes into `mockConfigFiles`.
 */
export const fs = {
  writeText(filepath: string, text: string): Promise<void> {
    mockConfigFiles.set(filepath.replace(/\.json$/, ''), JSON.parse(text))
    return Promise.resolve()
  },
}

/**
 * Mirrors the framework's `PluginSettings` and the `Settings` class it extends. The
 * constructor loads `data/<manifest.id>` synchronously, defaults sit on the prototype of
 * the stored values so that stored values win, `set` ignores an unchanged value, and a
 * save is debounced by one second and writes only the values that were set, through
 * `fs.writeText` as the framework's does.
 *
 * Constructed with no arguments, it is a bare store with no file, for tests that only
 * need get, set and onChange.
 */
export class PluginSettings {
  readonly filename: string | undefined
  private _version = 0
  private _defaults: Record<string, any> = {}
  private _data: Record<string, any> = Object.create(this._defaults)
  private _listeners: Record<string, Array<(key: string, value: any) => void>> = {}
  private _loaded = false
  private _saveTimer: ReturnType<typeof setTimeout> | undefined

  constructor(...args: [] | [app: unknown, manifest: { id: string }, options: { version: number }]) {
    if (args.length === 0) {
      this.filename = undefined
      return
    }
    const [, manifest, options] = args
    this.filename = `data/${manifest.id}`
    this._version = options.version
    this.load()
  }
  setDefault(defaults: Record<string, any>): void { Object.assign(this._defaults, defaults) }
  get(key: string): any { return this._data[key] }
  set(key: string, value: any): void {
    if (this._data[key] === value) return
    this._data[key] = value
    this._emit(key, value)
    this.save()
  }
  onChange(key: string, listener: (key: string, value: any) => void): () => void {
    (this._listeners[key] ??= []).push(listener)
    return () => { this._listeners[key] = this._listeners[key].filter(fn => fn !== listener) }
  }
  // The framework skips a load when the config directory has not changed since the last
  // one, so the load inside registerSettings() is a no-op after the constructor's.
  load(): void {
    if (this.filename === undefined || this._loaded) return
    this._loaded = true
    const previous = this._data
    const stored = mockConfigFiles.get(this.filename) ?? { version: this._version, settings: {} }
    this._version = stored.version
    this._data = Object.assign(Object.create(this._defaults), stored.settings)
    for (const key of Object.keys(this._defaults)) {
      if (this._data[key] !== previous[key]) this._emit(key, this._data[key])
    }
  }
  save(): void {
    const filename = this.filename
    if (filename === undefined) return
    clearTimeout(this._saveTimer)
    this._saveTimer = setTimeout(() => {
      // JSON drops the prototype, so defaults are not written, as in the framework.
      void fs.writeText(`${filename}.json`, JSON.stringify({ version: this._version, settings: this._data }))
    }, 1000)
  }
  private _emit(key: string, value: any): void { (this._listeners[key] || []).forEach(fn => fn(key, value)) }
}

export class Plugin {
  private _settings: PluginSettings | undefined
  get settings(): PluginSettings {
    if (!this._settings) throw new Error('[Plugin] Use `registerSettings()` register `PluginSettings` instance before using `settings`.')
    return this._settings
  }
  registerSettings(settings: PluginSettings): void {
    this._settings = settings
    this._settings.load()
  }
  registerMarkdownPostProcessor(_processor: any): void {}
  registerCommand(_command: any): void {}
  registerSettingTab(_tab: any): void {}
  register(_cleanup: () => void): void {}
}
