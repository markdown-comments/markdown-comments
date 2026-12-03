// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { Plugin } from '@typora-community-plugin/core'
import { CommentStore } from '@markdown-comments/core'
import { CommentPostProcessor } from './post-processor'
import { CommentPopover } from './comment-popover'
import { DEFAULTS, SETTINGS_STORAGE_KEY, CommentsSettingTab, clampOpacity, type CommentSettings } from './settings'
import { addCommentCommand, toggleVisibilityCommand, nextCommentCommand, prevCommentCommand, openSidebarCommand } from './commands'
import { computeMapping } from './source-mapper'
import type { PluginSettingsLike } from './types'
import { runCompatCheck, type CompatCheckStatus } from './compat-check'
import { log } from './debug-log'
import { promptForAuthorNameSafely } from './author-prompt'
import { LocalStorageSettings, readFrameworkSettings } from './local-settings'
import './styles.scss'

export default class MarkdownCommentsPlugin extends Plugin<CommentSettings> {
  private destroyed = false

  onload() {
    try {
      // Settings live in localStorage rather than in the framework's PluginSettings, which
      // saves its file through a shell command on macOS, and Typora asks the user to allow
      // each one. The framework's file is only read, on the first load, so that settings
      // saved by earlier versions carry over.
      const localSettings = new LocalStorageSettings(
        SETTINGS_STORAGE_KEY,
        () => readFrameworkSettings(this.app, this.manifest, Object.keys(DEFAULTS)),
      )
      this.register(() => localSettings.dispose())
      const settings: PluginSettingsLike = localSettings
      settings.setDefault?.(DEFAULTS as unknown as Record<string, unknown>)

      const store = new CommentStore()
      const postProcessor = new CommentPostProcessor(store)
      const popover = new CommentPopover(
        store,
        () => postProcessor.forceReprocess(),
        () => {
          const name = (settings.get('authorName') as string) || ''
          promptForAuthorNameSafely(settings)
          return name
        }
      )
      postProcessor.setPopover(popover)

      // Push a stored display setting into the renderer. Factored out so the
      // initial apply below and the onChange handlers share one code path.
      const applyShowResolved = (val: boolean) => postProcessor.setShowResolved(val)
      const applyShowArchived = (val: boolean) => postProcessor.setShowArchived(val)
      const applyHighlightOpacity = (val: number) => {
        const opacity = clampOpacity(val)
        document.documentElement.style.setProperty('--typora-comment-opacity', String(opacity))
      }

      // Wire settings → post-processor
      settings.onChange('showResolved', (_: string, val: boolean) => {
        applyShowResolved(val)
        postProcessor.forceReprocess()
      })
      settings.onChange('showArchived', (_: string, val: boolean) => {
        applyShowArchived(val)
        postProcessor.forceReprocess()
      })
      settings.onChange('highlightOpacity', (_: string, val: number) => {
        applyHighlightOpacity(val)
        postProcessor.forceReprocess()
      })

      // Apply the stored display settings once at load. Without this, stored
      // values reach the renderer only on change, so a restart with non-default
      // settings would render with the post-processor defaults until toggled.
      applyShowResolved(settings.get('showResolved') as boolean)
      applyShowArchived(settings.get('showArchived') as boolean)
      applyHighlightOpacity(settings.get('highlightOpacity') as number)

      this.registerMarkdownPostProcessor(postProcessor)

      const writingArea = document.getElementById('write')
      if (!writingArea) return
      this.registerCommand(addCommentCommand(popover, writingArea))
      this.registerCommand(toggleVisibilityCommand(writingArea))
      this.registerCommand(nextCommentCommand(store, popover, settings))
      this.registerCommand(prevCommentCommand(store, popover, settings))
      this.registerCommand(openSidebarCommand())

      // The latest compatibility check result, for the settings tab. When the check reuses
      // the result saved for these versions, this is the saved result.
      let compatStatus: CompatCheckStatus | null = null
      this.registerSettingTab(new CommentsSettingTab(settings, () => compatStatus))

      if (this.manifest) {
        const version = (this.manifest as unknown as { version: string }).version
        log(`onload: manifest v=${version}`)

        // Compat check after a short delay, so the document has had time to render
        // before any warning toast can appear.
        setTimeout(() => {
          if (this.destroyed) return
          try {
            runCompatCheck(settings, version, {
              store,
              isDestroyed: () => this.destroyed,
              onResult: status => { compatStatus = status },
            })
          } catch (e) {
            log(`runCompatCheck threw: ${e instanceof Error ? e.message : String(e)}`)
          }
        }, 500)
      } else {
        log('onload: no manifest available')
      }

      // Gutter "+" button — appears when text is selected
      const gutterBtn = document.createElement('button')
      gutterBtn.className = 'typora-comment-gutter-btn'
      gutterBtn.innerHTML = '<svg viewBox="0 0 14 14" width="14" height="14"><path d="M7 1v12M1 7h12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
      gutterBtn.title = 'Add Comment'
      gutterBtn.style.display = 'none'
      gutterBtn.setAttribute('contenteditable', 'false')
      gutterBtn.style.pointerEvents = 'auto'
      gutterBtn.style.userSelect = 'none'
      gutterBtn.style.webkitUserSelect = 'none'
      document.body.appendChild(gutterBtn)

      let savedRange: Range | null = null
      let savedText = ''

      const updateGutterBtn = () => {
        const sel = window.getSelection()
        if (!sel || sel.isCollapsed || popover.isVisible) {
          // Only hide if we're not hovering the button
          if (!gutterBtn.matches(':hover')) {
            gutterBtn.style.display = 'none'
          }
          return
        }
        savedRange = sel.getRangeAt(0).cloneRange()
        savedText = sel.toString()
        const rect = savedRange.getBoundingClientRect()
        if (rect.width === 0) { gutterBtn.style.display = 'none'; return }
        // Position in the gutter: inside #write's padding-left area
        const writeRect = writingArea.getBoundingClientRect()
        gutterBtn.style.display = 'flex'
        gutterBtn.style.position = 'fixed'
        gutterBtn.style.top = `${rect.top + rect.height / 2 - 14}px`
        gutterBtn.style.left = `${writeRect.left - 13}px`
      }

      // Compute mapping from selection to Markdown source with prefix/suffix.
      // onclick used deliberately — addEventListener doesn't fire in Typora's WKWebView
      // for dynamically created elements outside #write
      gutterBtn.onclick = (e) => {
        e.preventDefault()
        if (!savedRange || !savedText) return
        if (!savedRange.startContainer.isConnected) { savedRange = null; return }
        const rect = savedRange.getBoundingClientRect()
        const sel = window.getSelection()
        if (sel) { sel.removeAllRanges(); sel.addRange(savedRange) }
        const mapping = computeMapping(sel!, savedText, writingArea)
        gutterBtn.style.display = 'none'
        popover.showCreate(rect, mapping.targetExact, mapping)
      }

      // Also try keyboard shortcut directly on the document
      const onKeyDown = (e: KeyboardEvent) => {
        if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === 'c') {
          e.preventDefault()
          const sel = window.getSelection()
          if (!sel || sel.isCollapsed) return
          const rect = sel.getRangeAt(0).getBoundingClientRect()
          const text = sel.toString()
          const mapping = computeMapping(sel, text, writingArea)
          popover.showCreate(rect, mapping.targetExact, mapping)
        }
      }
      document.addEventListener('keydown', onKeyDown)

      document.addEventListener('selectionchange', updateGutterBtn)
      this.register(() => {
        document.removeEventListener('keydown', onKeyDown)
        document.removeEventListener('selectionchange', updateGutterBtn)
        gutterBtn.remove()
        popover.destroy()
      })

      // Trigger initial highlight render — Typora may have finished rendering
      // before the plugin loaded, so the post-processor was never called
      setTimeout(() => {
        if (this.destroyed) return
        postProcessor.forceReprocess()
      }, 50)
    } catch (e) {
      const errMsg = e instanceof Error ? e.stack || e.message : String(e)
      log(`Plugin load error: ${errMsg}`)
      // Show error via framework Notice (the only visible output in Typora macOS)
      try {
        const core = (globalThis as any)[Symbol.for('typora-plugin-core@v2')]
        if (core?.Notice) {
          const n = new core.Notice(`[markdown-comments] Load error:\n${errMsg}`, 0)
          n.setCloseable(true)
        }
      } catch {}
    }
  }

  onunload() {
    this.destroyed = true
  }
}
