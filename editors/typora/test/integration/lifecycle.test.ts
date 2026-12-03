// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { parseComments } from '@markdown-comments/core'
import { addComment, updateComment, deleteComment, addReply } from '@markdown-comments/core'
import { CommentStore } from '@markdown-comments/core'
import { CommentData, ReplyData } from '../../src/types'
import type { CommentsSettingTab } from '../../src/settings'
import { CommentPostProcessor } from '../../src/post-processor'
import { getEntries } from '../../src/debug-log'
import { LocalStorageSettings } from '../../src/local-settings'
import { PluginSettings, fs, mockConfigFiles } from '../__mocks__/typora-core'
import { findScenarioBlock, loadFixture, mockBlockFromFixture } from '../fixture-loader'

describe('Comment Lifecycle Integration', () => {
  it('should handle full comment lifecycle', () => {
    let markdown = `# Test Document

This is a test paragraph with some content.`

    const store = new CommentStore()

    // Add initial comment
    const comment: CommentData = {
      id: 'comment-1',
      target: { exact: 'test paragraph' },
      content: 'Initial comment',
      created: { timestamp: '2024-01-01T00:00:00Z' }
    }

    markdown = addComment(markdown, comment)
    store.refresh(markdown)

    let comments = store.getComments()
    expect(comments).toHaveLength(1)
    expect(comments[0].data.content).toBe('Initial comment')
    expect(comments[0].data.status).toBeUndefined()

    // Update comment content
    markdown = updateComment(markdown, 'comment-1', { content: 'Updated comment' })
    store.refresh(markdown)

    comments = store.getComments()
    expect(comments[0].data.content).toBe('Updated comment')

    // Add reply
    const reply: ReplyData = {
      id: 'reply-1',
      content: 'Reply content',
      created: { timestamp: '2024-01-01T01:00:00Z' }
    }

    markdown = addReply(markdown, 'comment-1', reply)
    store.refresh(markdown)

    comments = store.getComments()
    expect(comments[0].data.replies).toHaveLength(1)
    expect(comments[0].data.replies![0].content).toBe('Reply content')

    // Update comment status to resolved
    markdown = updateComment(markdown, 'comment-1', { status: 'resolved' })
    store.refresh(markdown)

    const resolvedComments = store.getByStatus('resolved')
    expect(resolvedComments).toHaveLength(1)
    expect(resolvedComments[0].data.status).toBe('resolved')

    const openComments = store.getByStatus('open')
    expect(openComments).toHaveLength(0)

    // Delete comment
    markdown = deleteComment(markdown, 'comment-1')
    store.refresh(markdown)

    comments = store.getComments()
    expect(comments).toHaveLength(0)
  })

  it('should handle double dash escaping round-trip', () => {
    let markdown = `# Test Document

This is a paragraph with -- double dashes.`

    const store = new CommentStore()

    const comment: CommentData = {
      id: 'comment-1',
      target: { exact: 'paragraph with -- double' },
      content: 'Comment with -- double dashes in content',
      created: { timestamp: '2024-01-01T00:00:00Z' }
    }

    markdown = addComment(markdown, comment)
    store.refresh(markdown)

    const comments = store.getComments()
    expect(comments).toHaveLength(1)
    expect(comments[0].data.target.exact).toBe('paragraph with -- double')
    expect(comments[0].data.content).toBe('Comment with -- double dashes in content')
  })

  it('should handle afterBlockOffset parameter', () => {
    let markdown = `# Test Document

First paragraph.

Second paragraph.`

    const store = new CommentStore()

    const comment: CommentData = {
      id: 'comment-1',
      target: { exact: 'Second paragraph' },
      content: 'Comment on second paragraph',
      created: { timestamp: '2024-01-01T00:00:00Z' }
    }

    // Add comment after first block (heading + first paragraph)
    markdown = addComment(markdown, comment, 2)
    store.refresh(markdown)

    const comments = store.getComments()
    expect(comments).toHaveLength(1)
    expect(comments[0].data.target.exact).toBe('Second paragraph')
    expect(comments[0].data.content).toBe('Comment on second paragraph')
  })
})

describe('Plugin initialization regression', () => {
  it('plugin loads without crashing when settings are unavailable', async () => {
    // This tests the regression where this.settings threw because
    // registerSettings() was never called by the framework
    const { default: PluginClass } = await import('../../src/main')

    // Create a minimal plugin instance that mimics the framework
    const instance = Object.create(PluginClass.prototype)
    // settings getter throws (like the real framework)
    Object.defineProperty(instance, 'settings', {
      get() { throw new Error('[Plugin] Use registerSettings() before using settings.') }
    })
    instance.registerMarkdownPostProcessor = () => {}
    instance.registerCommand = () => {}
    instance.registerSettingTab = () => {}
    // Run the registered cleanups at the end so document listeners don't leak
    // into later tests.
    const cleanups: Array<() => void> = []
    instance.register = (fn: () => void) => { cleanups.push(fn) }

    // Mock globals
    ;(globalThis as any).File = {
      editor: { getMarkdown: () => 'test' },
      reloadContent: () => {},
    }
    const writeEl = document.createElement('div')
    writeEl.id = 'write'
    document.body.appendChild(writeEl)

    // Should NOT throw, because the plugin never reads the framework's settings getter
    expect(() => instance.onload()).not.toThrow()

    cleanups.forEach(fn => fn())
    document.body.removeChild(writeEl)
  })

  it('removes its document keydown listener on unload', async () => {
    const { default: PluginClass } = await import('../../src/main')
    // onload schedules a deferred reprocess, which must not run after the test.
    vi.useFakeTimers()
    try {
      const instance = Object.create(PluginClass.prototype)
      instance.registerMarkdownPostProcessor = () => {}
      instance.registerCommand = () => {}
      instance.registerSettingTab = () => {}
      const cleanups: Array<() => void> = []
      instance.register = (fn: () => void) => { cleanups.push(fn) }

      const writeEl = document.createElement('div')
      writeEl.id = 'write'
      document.body.appendChild(writeEl)

      const shortcut = () =>
        new KeyboardEvent('keydown', { key: 'c', metaKey: true, shiftKey: true, cancelable: true })

      instance.onload()
      const whileLoaded = shortcut()
      document.dispatchEvent(whileLoaded)
      expect(whileLoaded.defaultPrevented).toBe(true)

      instance.onunload()
      cleanups.forEach(fn => fn())
      const afterUnload = shortcut()
      document.dispatchEvent(afterUnload)
      expect(afterUnload.defaultPrevented).toBe(false)

      document.body.removeChild(writeEl)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('Plugin settings persistence', () => {
  const MANIFEST = { id: 'markdown-comments.markdown-comments', version: '0.3.1' }
  const DATA_FILE = 'data/markdown-comments.markdown-comments'
  // Written out rather than imported, so that a change to the key fails these tests.
  const STORAGE_KEY = 'markdown-comments.markdown-comments/settings'
  const OPACITY_VAR = '--typora-comment-opacity'
  const CORE = Symbol.for('typora-plugin-core@v2')

  let writeEl: HTMLElement

  beforeEach(() => {
    // onload schedules a deferred reprocess and compat check, and saves are debounced.
    vi.useFakeTimers()
    mockConfigFiles.clear()
    // Node defines a global localStorage of its own, which is undefined unless Node runs with
    // --localstorage-file, and vitest keeps it instead of happy-dom's. Each test gets an
    // empty happy-dom one.
    vi.stubGlobal('localStorage', new Storage())
    // The happy-dom document is shared across the file, so an earlier load can leave this set.
    document.documentElement.style.removeProperty(OPACITY_VAR)
    writeEl = document.createElement('div')
    writeEl.id = 'write'
    document.body.appendChild(writeEl)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
    writeEl.remove()
    mockConfigFiles.clear()
    document.documentElement.style.removeProperty(OPACITY_VAR)
  })

  /** Loads the plugin the way the framework does and returns its settings tab. */
  async function loadPlugin(customise?: (instance: any) => void) {
    const { default: PluginClass } = await import('../../src/main')
    const instance = Object.create(PluginClass.prototype)
    instance.app = {}
    instance.manifest = MANIFEST
    instance.registerMarkdownPostProcessor = () => {}
    instance.registerCommand = () => {}
    const tabs: CommentsSettingTab[] = []
    instance.registerSettingTab = (tab: CommentsSettingTab) => { tabs.push(tab) }
    const cleanups: Array<() => void> = []
    instance.register = (fn: () => void) => { cleanups.push(fn) }
    customise?.(instance)

    instance.onload()
    expect(tabs).toHaveLength(1)

    // Unloading first stops the deferred onload work from running when timers advance.
    const unload = () => {
      instance.onunload()
      cleanups.forEach(fn => fn())
    }
    return { instance, tab: tabs[0], unload }
  }

  /** Renders the settings tab and returns the recorded entry of the named setting. */
  function settingEntry(tab: CommentsSettingTab, name: string) {
    tab.onshow()
    const { recorded } = tab as unknown as {
      recorded: { settings: Array<{ name?: string; texts: HTMLInputElement[]; checkboxes: HTMLInputElement[] }> }
    }
    const entry = recorded.settings.filter(s => s.name === name).at(-1)
    expect(entry).toBeDefined()
    return entry!
  }

  /** Renders the settings tab and returns the text input of the named setting. */
  function textInput(tab: CommentsSettingTab, name: string): HTMLInputElement {
    return settingEntry(tab, name).texts[0]
  }

  /** Renders the settings tab and returns the checkbox of the named setting. */
  function checkbox(tab: CommentsSettingTab, name: string): HTMLInputElement {
    return settingEntry(tab, name).checkboxes[0]
  }

  function typeInto(input: HTMLInputElement, value: string): void {
    input.value = value
    input.onchange?.(new Event('change'))
  }

  function setChecked(input: HTMLInputElement, checked: boolean): void {
    input.checked = checked
    input.onchange?.(new Event('change'))
  }

  function enableDebugMode(tab: CommentsSettingTab): void {
    setChecked(checkbox(tab, 'Debug mode'), true)
  }

  /** The parsed localStorage entry, or null when there is none. */
  function storedSettings(): unknown {
    const text = localStorage.getItem(STORAGE_KEY)
    return text === null ? null : JSON.parse(text)
  }

  function storeSettings(settings: Record<string, unknown>): void {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, settings }))
  }

  /**
   * Records every path to the framework's settings file and to a shell command: the
   * framework's save, its fs.writeText, the framework's Shell, which the plugin's shellRun
   * prefers, and Typora's controller.runCommand bridge, which both of them call.
   */
  function watchFrameworkWrites() {
    const save = vi.spyOn(PluginSettings.prototype, 'save')
    const writeText = vi.spyOn(fs, 'writeText')
    const shellRun = vi.fn(() => Promise.resolve(''))
    const callHandler = vi.fn()
    const core = (globalThis as Record<symbol, object | undefined>)[CORE]
    vi.stubGlobal(CORE, { ...core, Shell: { run: shellRun } })
    vi.stubGlobal('bridge', { callHandler })
    return {
      expectNone() {
        expect(save).not.toHaveBeenCalled()
        expect(writeText).not.toHaveBeenCalled()
        expect(shellRun).not.toHaveBeenCalled()
        expect(callHandler).not.toHaveBeenCalled()
      },
    }
  }

  it('keeps settings in localStorage without registering framework settings', async () => {
    const { instance, tab, unload } = await loadPlugin()

    // The framework's getter throws until registerSettings() is called.
    expect(() => instance.settings).toThrow()

    typeInto(textInput(tab, 'Author name'), 'Test Author')
    expect(storedSettings()).toEqual({ version: 1, settings: { authorName: 'Test Author' } })

    unload()
  })

  it('saves a changed setting so that it is still set after a restart', async () => {
    const first = await loadPlugin()
    typeInto(textInput(first.tab, 'Author name'), 'Test Author')
    first.unload()
    vi.advanceTimersByTime(1000)

    // Only the value that was set is stored. Defaults stay out of the entry.
    expect(storedSettings()).toEqual({ version: 1, settings: { authorName: 'Test Author' } })
    expect(mockConfigFiles.size).toBe(0)

    const second = await loadPlugin()
    expect(textInput(second.tab, 'Author name').value).toBe('Test Author')
    second.unload()
  })

  it('keeps values saved by an earlier session instead of overwriting them with defaults', async () => {
    storeSettings({ authorName: 'Test Author', highlightOpacity: 0.7 })

    const { tab, unload } = await loadPlugin()

    expect(textInput(tab, 'Author name').value).toBe('Test Author')
    expect(textInput(tab, 'Highlight opacity').value).toBe('0.7')
    // A key missing from the stored entry still gets its default.
    expect(checkbox(tab, 'Show resolved comments').checked).toBe(true)
    expect(storedSettings()).toEqual({ version: 1, settings: { authorName: 'Test Author', highlightOpacity: 0.7 } })

    unload()
  })

  it('starts from defaults without throwing when the stored settings are corrupt, and ignores the framework file', async () => {
    localStorage.setItem(STORAGE_KEY, '{"version":1,"settings":{"authorName":')
    mockConfigFiles.set(DATA_FILE, { version: 1, settings: { authorName: 'File Author' } })

    const { tab, unload } = await loadPlugin()

    expect(getEntries().some(e => e.includes('the stored settings are corrupt'))).toBe(true)
    expect(textInput(tab, 'Author name').value).toBe('')
    expect(textInput(tab, 'Highlight opacity').value).toBe('0.3')
    expect(checkbox(tab, 'Show resolved comments').checked).toBe(true)

    // The next change replaces the corrupt entry.
    typeInto(textInput(tab, 'Author name'), 'Test Author')
    expect(storedSettings()).toEqual({ version: 1, settings: { authorName: 'Test Author' } })
    unload()
  })

  it('keeps a change for the session and logs once when localStorage refuses to save it', async () => {
    vi.stubGlobal('File', { editor: { getMarkdown: () => '' } })
    const { tab, unload } = await loadPlugin()
    const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('quota exceeded while saving a setting', 'QuotaExceededError')
    })

    typeInto(textInput(tab, 'Author name'), 'Test Author')
    typeInto(textInput(tab, 'Highlight opacity'), '0.8')

    expect(textInput(tab, 'Author name').value).toBe('Test Author')
    expect(document.documentElement.style.getPropertyValue(OPACITY_VAR)).toBe('0.8')
    expect(setItem).toHaveBeenCalledTimes(2)
    expect(getEntries().filter(e => e.includes('quota exceeded while saving a setting'))).toHaveLength(1)
    unload()
  })

  it('applies a setting that another window saves while it is loaded, and stops after it unloads', async () => {
    // The opacity change reprocesses the document. An empty one renders nothing.
    vi.stubGlobal('File', { editor: { getMarkdown: () => '' } })
    // happy-dom's Storage sends no storage event, so each save from the other window announces itself.
    const otherWindowSaves = (settings: Record<string, unknown>) => {
      storeSettings(settings)
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, storageArea: localStorage }))
    }
    const { unload } = await loadPlugin()

    otherWindowSaves({ highlightOpacity: 0.8 })
    expect(document.documentElement.style.getPropertyValue(OPACITY_VAR)).toBe('0.8')

    unload()
    otherWindowSaves({ highlightOpacity: 0.5 })
    expect(document.documentElement.style.getPropertyValue(OPACITY_VAR)).toBe('0.8')
  })

  describe('migration from the framework settings file', () => {
    it('copies the known settings into localStorage on the first load, without the old compatibility results', async () => {
      mockConfigFiles.set(DATA_FILE, {
        version: 1,
        settings: {
          authorName: 'Test Author',
          highlightOpacity: 0.7,
          authorNamePromptSeen: true,
          compatCheckVersion: '1.14.18',
          compatCheckPluginVersion: '0.3.1',
          compatCheckResult: 'warn',
          compatCheckTimestamp: 1,
          compatCheckDismissed: true,
        },
      })

      const { tab, unload } = await loadPlugin()

      expect(storedSettings()).toEqual({
        version: 1,
        settings: { authorName: 'Test Author', highlightOpacity: 0.7, authorNamePromptSeen: true },
      })
      expect(textInput(tab, 'Author name').value).toBe('Test Author')
      expect(textInput(tab, 'Highlight opacity').value).toBe('0.7')
      unload()
    })

    it('ignores the framework file once localStorage holds the settings', async () => {
      mockConfigFiles.set(DATA_FILE, { version: 1, settings: { authorName: 'Test Author' } })
      const first = await loadPlugin()
      typeInto(textInput(first.tab, 'Author name'), 'New Author')
      first.unload()
      vi.advanceTimersByTime(1000)

      // The plugin never writes the file, so it still holds the old value.
      expect(mockConfigFiles.get(DATA_FILE)).toEqual({ version: 1, settings: { authorName: 'Test Author' } })
      mockConfigFiles.set(DATA_FILE, { version: 1, settings: { authorName: 'Test Author', showArchived: true } })

      const second = await loadPlugin()
      expect(textInput(second.tab, 'Author name').value).toBe('New Author')
      expect(checkbox(second.tab, 'Show archived comments').checked).toBe(false)
      second.unload()
    })

    it('starts from defaults and stores an empty entry when there is no framework file', async () => {
      const { tab, unload } = await loadPlugin()

      expect(storedSettings()).toEqual({ version: 1, settings: {} })
      expect(textInput(tab, 'Author name').value).toBe('')
      expect(textInput(tab, 'Highlight opacity').value).toBe('0.3')
      unload()
    })

    it('starts from defaults and logs when the framework settings cannot be read', async () => {
      const load = vi.spyOn(PluginSettings.prototype, 'load').mockImplementation(() => {
        throw new Error('config unreadable')
      })
      const { tab, unload } = await loadPlugin()

      expect(load).toHaveBeenCalled()
      expect(getEntries().some(e => e.includes('could not read the earlier settings') && e.includes('config unreadable'))).toBe(true)

      expect(textInput(tab, 'Highlight opacity').value).toBe('0.3')
      typeInto(textInput(tab, 'Author name'), 'Test Author')
      expect(textInput(tab, 'Author name').value).toBe('Test Author')
      unload()
    })
  })

  describe('framework writes', () => {
    it('makes none on a fresh install', async () => {
      const writes = watchFrameworkWrites()

      const { unload } = await loadPlugin()
      // The check runs 500 ms after load, and the framework saves 1 s after a change.
      vi.advanceTimersByTime(1500)

      writes.expectNone()
      expect(mockConfigFiles.size).toBe(0)
      unload()
    })

    it('makes none while it migrates an existing framework file', async () => {
      mockConfigFiles.set(DATA_FILE, {
        version: 1,
        settings: { authorName: 'Test Author', showResolved: false, compatCheckResult: 'warn' },
      })
      const file = JSON.parse(JSON.stringify(mockConfigFiles.get(DATA_FILE)))
      const writes = watchFrameworkWrites()

      const { unload } = await loadPlugin()
      vi.advanceTimersByTime(1500)

      writes.expectNone()
      expect(mockConfigFiles.get(DATA_FILE)).toEqual(file)
      expect(storedSettings()).toEqual({ version: 1, settings: { authorName: 'Test Author', showResolved: false } })
      unload()
    })

    it('makes none when each setting in the settings tab changes', async () => {
      mockConfigFiles.set(DATA_FILE, { version: 1, settings: { authorName: 'File Author' } })
      // The display settings reprocess the document. An empty one renders nothing.
      vi.stubGlobal('File', { editor: { getMarkdown: () => '' } })
      const writes = watchFrameworkWrites()
      const { tab, unload } = await loadPlugin()

      typeInto(textInput(tab, 'Author name'), 'Test Author')
      setChecked(checkbox(tab, 'Show resolved comments'), false)
      setChecked(checkbox(tab, 'Show archived comments'), true)
      typeInto(textInput(tab, 'Highlight opacity'), '0.8')
      enableDebugMode(tab)
      vi.advanceTimersByTime(1500)

      writes.expectNone()
      expect(mockConfigFiles.get(DATA_FILE)).toEqual({ version: 1, settings: { authorName: 'File Author' } })
      expect(storedSettings()).toEqual({
        version: 1,
        settings: { authorName: 'Test Author', showResolved: false, showArchived: true, highlightOpacity: 0.8, debugMode: true },
      })
      unload()
    })
  })

  // Each value differs from its default, so a renderer still on defaults fails.
  const SAVED_DISPLAY = { showResolved: false, showArchived: true, highlightOpacity: 0.6 }

  describe.each([
    ['stored in localStorage', (settings: Record<string, unknown>) => storeSettings(settings)],
    ['saved in the framework file', (settings: Record<string, unknown>) => {
      mockConfigFiles.set(DATA_FILE, { version: 1, settings })
    }],
  ])('display settings %s', (_source, seed) => {
    it('applies saved show-resolved and show-archived values to the post-processor on load', async () => {
      seed(SAVED_DISPLAY)
      const setShowResolved = vi.spyOn(CommentPostProcessor.prototype, 'setShowResolved')
      const setShowArchived = vi.spyOn(CommentPostProcessor.prototype, 'setShowArchived')

      const { unload } = await loadPlugin()

      expect(setShowResolved).toHaveBeenLastCalledWith(false)
      expect(setShowArchived).toHaveBeenLastCalledWith(true)
      unload()
    })

    it('sets the highlight opacity from the saved value on load, and a later change still updates it', async () => {
      seed(SAVED_DISPLAY)
      // The onChange handler reprocesses, which reads the markdown. An empty document
      // matches the post-processor's initial cache, so it returns without rendering.
      vi.stubGlobal('File', { editor: { getMarkdown: () => '' } })

      const { tab, unload } = await loadPlugin()
      expect(document.documentElement.style.getPropertyValue(OPACITY_VAR)).toBe('0.6')

      typeInto(textInput(tab, 'Highlight opacity'), '0.8')
      expect(document.documentElement.style.getPropertyValue(OPACITY_VAR)).toBe('0.8')
      unload()
    })

    it('clamps an out-of-range saved highlight opacity on load', async () => {
      seed({ highlightOpacity: 1.5 })

      const { unload } = await loadPlugin()

      expect(document.documentElement.style.getPropertyValue(OPACITY_VAR)).toBe('1')
      unload()
    })
  })

  describe('compatibility check', () => {
    const TYPORA_VERSION = '1.14.18'
    const VERSION_PAIR = `${TYPORA_VERSION}/${MANIFEST.version}`
    const BOLD_FIXTURE = findScenarioBlock(loadFixture(), 'bold-mid-paragraph')

    /** Stands in for the framework's Notice, so that a test can click the warning's Dismiss button. */
    class FakeNotice {
      static shown: FakeNotice[] = []
      containerEl = document.createElement('div')
      constructor(readonly message: string, _duration?: number) {
        const content = document.createElement('div')
        content.className = 'typ-notice__content'
        this.containerEl.appendChild(content)
      }
      setCloseable(): this { return this }
      show(): void { FakeNotice.shown.push(this) }
      close(): void {}
    }

    beforeEach(() => {
      vi.stubGlobal('_options', { appVersion: TYPORA_VERSION })
      FakeNotice.shown = []
      vi.stubGlobal(Symbol.for('typora-plugin-core@v2'), { Notice: FakeNotice })
    })

    /** An empty document, as at startup before Typora renders it. Every check is inconclusive on it. */
    function stubEmptyDocument(): void {
      vi.stubGlobal('File', { editor: { getMarkdown: () => '' } })
    }

    /** Renders the fixture block into #write and returns the node map and the block's cid. */
    function renderDocument(): { allNodes: Map<string, unknown>; cid: string } {
      const allNodes = new Map<string, unknown>()
      vi.stubGlobal('File', { editor: { getMarkdown: () => BOLD_FIXTURE.toMark, nodeMap: { allNodes } } })
      const { blockEl, cid } = mockBlockFromFixture(BOLD_FIXTURE)
      writeEl.appendChild(blockEl)
      return { allNodes, cid }
    }

    /** Renders the settings tab and returns the compatibility row that this render added, if any. */
    function compatRow(tab: CommentsSettingTab): string | undefined {
      const { recorded } = tab as unknown as { recorded: { settings: Array<{ name?: string }> } }
      const before = recorded.settings.length
      tab.onshow()
      return recorded.settings.slice(before).map(s => s.name).find(name => name?.startsWith('Compatibility:'))
    }

    /** Records the post-processor that the plugin registers, which Typora calls when it renders. */
    function captureProcessor(processors: CommentPostProcessor[]) {
      return (instance: { registerMarkdownPostProcessor: (p: CommentPostProcessor) => void }) => {
        instance.registerMarkdownPostProcessor = p => { processors.push(p) }
      }
    }

    /** Makes the rendered block fail the toMark-available check, and returns a function that repairs it. */
    function breakDocument({ allNodes, cid }: { allNodes: Map<string, unknown>; cid: string }): () => void {
      const node = allNodes.get(cid)
      // A block whose toMark returns a number fails the toMark-available check.
      allNodes.set(cid, { toMark: () => 42 })
      return () => { allNodes.set(cid, node) }
    }

    /** The result that the check saved in the stored entry. */
    function savedCompatResult(): unknown {
      return (storedSettings() as { settings: Record<string, unknown> } | null)?.settings.compatCheckCache
    }

    /** Matches a result that a run saved for `pair`. */
    function savedAs(outcome: 'pass' | 'warn', pair = VERSION_PAIR) {
      return { for: pair, outcome, summary: expect.stringContaining('toMark-available='), timestamp: expect.any(Number) }
    }

    function clickDismiss(notice: FakeNotice): void {
      const dismiss = Array.from(notice.containerEl.querySelectorAll('button')).find(b => b.textContent === 'Dismiss')
      expect(dismiss).toBeDefined()
      dismiss!.click()
    }

    it('saves a passing result on the first load, without a framework write or a shell command', async () => {
      const set = vi.spyOn(LocalStorageSettings.prototype, 'set')
      const writes = watchFrameworkWrites()
      renderDocument()

      const { tab, unload } = await loadPlugin()
      // The check runs 500 ms after load, and the framework saves 1 s after a change.
      vi.advanceTimersByTime(1500)

      expect(set.mock.calls).toEqual([['compatCheckCache', savedAs('pass')]])
      writes.expectNone()
      expect(mockConfigFiles.size).toBe(0)
      expect(storedSettings()).toEqual({ version: 1, settings: { compatCheckCache: savedAs('pass') } })

      enableDebugMode(tab)
      expect(compatRow(tab)).toContain('checks pass on Typora 1.14.18 (checked just now)')
      unload()
    })

    it('reuses the saved result on the next load with the same versions, and shows when it was checked', async () => {
      storeSettings({ debugMode: true })
      const writes = watchFrameworkWrites()
      const rendered = renderDocument()
      const first = await loadPlugin()
      vi.advanceTimersByTime(500)
      first.unload()
      const saved = savedCompatResult()
      expect(saved).toEqual(savedAs('pass'))

      // Two hours later the document fails a check, which a run of the checks would warn about.
      vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000)
      breakDocument(rendered)
      const set = vi.spyOn(LocalStorageSettings.prototype, 'set')
      const second = await loadPlugin()
      vi.advanceTimersByTime(1500)

      expect(FakeNotice.shown).toHaveLength(0)
      expect(compatRow(second.tab)).toContain('checks pass on Typora 1.14.18 (checked 2h ago)')
      expect(set).not.toHaveBeenCalled()
      expect(savedCompatResult()).toEqual(saved)
      writes.expectNone()
      expect(mockConfigFiles.size).toBe(0)
      second.unload()
    })

    it.each([
      ['Typora', () => { vi.stubGlobal('_options', { appVersion: '1.14.19' }) }, `1.14.19/${MANIFEST.version}`],
      ['plugin', (instance: { manifest: unknown }) => { instance.manifest = { ...MANIFEST, version: '0.3.2' } }, `${TYPORA_VERSION}/0.3.2`],
    ])('runs the checks again after the %s version changes, and saves the new result', async (_which, upgrade, newPair) => {
      const writes = watchFrameworkWrites()
      const rendered = renderDocument()
      const first = await loadPlugin()
      vi.advanceTimersByTime(500)
      first.unload()
      expect(savedCompatResult()).toEqual(savedAs('pass'))

      breakDocument(rendered)
      const second = await loadPlugin(upgrade)
      vi.advanceTimersByTime(1500)

      expect(FakeNotice.shown).toHaveLength(1)
      expect(savedCompatResult()).toEqual(savedAs('warn', newPair))
      writes.expectNone()
      expect(mockConfigFiles.size).toBe(0)
      second.unload()
    })

    it('saves nothing while an inconclusive check waits for the document, and saves the retry\'s result', async () => {
      const set = vi.spyOn(LocalStorageSettings.prototype, 'set')
      const writes = watchFrameworkWrites()
      stubEmptyDocument()
      const processors: CommentPostProcessor[] = []

      const { tab, unload } = await loadPlugin(captureProcessor(processors))
      vi.advanceTimersByTime(500)
      expect(set).not.toHaveBeenCalled()
      // Typora renders the document, which refreshes the comment store and starts the retry.
      renderDocument()
      processors[0].process(writeEl)
      vi.advanceTimersByTime(500 + 1000)

      expect(set.mock.calls).toEqual([['compatCheckCache', savedAs('pass')]])
      writes.expectNone()
      expect(mockConfigFiles.size).toBe(0)
      expect(storedSettings()).toEqual({ version: 1, settings: { compatCheckCache: savedAs('pass') } })

      enableDebugMode(tab)
      expect(compatRow(tab)).toContain('checks pass on Typora 1.14.18')
      unload()
    })

    it('stops waiting for the document after 60 seconds without saving, so the next load runs the checks again', async () => {
      const set = vi.spyOn(LocalStorageSettings.prototype, 'set')
      const writes = watchFrameworkWrites()
      stubEmptyDocument()
      const processors: CommentPostProcessor[] = []

      const first = await loadPlugin(captureProcessor(processors))
      vi.advanceTimersByTime(500 + 60_000)
      // The document renders after the limit, so no retry runs.
      renderDocument()
      processors[0].process(writeEl)
      vi.advanceTimersByTime(500 + 1000)

      expect(set).not.toHaveBeenCalled()
      writes.expectNone()
      expect(mockConfigFiles.size).toBe(0)
      expect(storedSettings()).toEqual({ version: 1, settings: {} })

      enableDebugMode(first.tab)
      expect(compatRow(first.tab)).toContain('could not be verified on Typora 1.14.18')
      first.unload()

      const second = await loadPlugin()
      vi.advanceTimersByTime(500)
      expect(compatRow(second.tab)).toContain('checks pass on Typora 1.14.18')
      expect(savedCompatResult()).toEqual(savedAs('pass'))
      writes.expectNone()
      second.unload()
    })

    it('ignores the results that earlier versions saved, and saves its own', async () => {
      // An earlier version saved a dismissed warning for these same versions.
      mockConfigFiles.set(DATA_FILE, {
        version: 1,
        settings: {
          debugMode: true,
          compatCheckVersion: TYPORA_VERSION,
          compatCheckPluginVersion: MANIFEST.version,
          compatCheckResult: 'warn',
          compatCheckTimestamp: 1,
          compatCheckDismissed: true,
        },
      })
      const saved = JSON.parse(JSON.stringify(mockConfigFiles.get(DATA_FILE)))
      const writes = watchFrameworkWrites()
      renderDocument()

      const first = await loadPlugin()
      expect(compatRow(first.tab)).toBeUndefined()
      vi.advanceTimersByTime(500)
      expect(compatRow(first.tab)).toContain('checks pass on Typora 1.14.18')
      first.unload()

      const second = await loadPlugin()
      expect(compatRow(second.tab)).toBeUndefined()
      vi.advanceTimersByTime(500)
      expect(compatRow(second.tab)).toContain('checks pass on Typora 1.14.18')
      second.unload()

      // No load removed or rewrote the old keys, and the migration left them behind.
      vi.advanceTimersByTime(1000)
      expect(mockConfigFiles.get(DATA_FILE)).toEqual(saved)
      expect(storedSettings()).toEqual({ version: 1, settings: { debugMode: true, compatCheckCache: savedAs('pass') } })
      writes.expectNone()
    })

    it('shows a saved warning on each load until it is dismissed for those versions, and again after Typora changes', async () => {
      const writes = watchFrameworkWrites()
      const rendered = renderDocument()
      const repair = breakDocument(rendered)

      const first = await loadPlugin()
      vi.advanceTimersByTime(1500)
      expect(FakeNotice.shown).toHaveLength(1)
      expect(storedSettings()).toEqual({ version: 1, settings: { compatCheckCache: savedAs('warn') } })
      first.unload()

      // The document now passes every check, so only the saved result can warn.
      repair()
      const second = await loadPlugin()
      vi.advanceTimersByTime(1500)
      expect(FakeNotice.shown).toHaveLength(2)
      clickDismiss(FakeNotice.shown[1])
      vi.advanceTimersByTime(1000)
      expect(storedSettings()).toEqual({
        version: 1,
        settings: { compatCheckCache: savedAs('warn'), compatCheckDismissedFor: VERSION_PAIR },
      })
      second.unload()

      const third = await loadPlugin()
      vi.advanceTimersByTime(1500)
      expect(FakeNotice.shown).toHaveLength(2)
      third.unload()

      // A new Typora version runs the checks again, and its warning shows although the earlier one was dismissed.
      breakDocument(rendered)
      vi.stubGlobal('_options', { appVersion: '1.14.19' })
      const fourth = await loadPlugin()
      vi.advanceTimersByTime(1500)
      expect(FakeNotice.shown).toHaveLength(3)
      expect(savedCompatResult()).toEqual(savedAs('warn', `1.14.19/${MANIFEST.version}`))
      fourth.unload()

      writes.expectNone()
      expect(mockConfigFiles.size).toBe(0)
    })
  })
})
