// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import type { CommentData, ReplyData } from './types'
import type { CommentStore } from '@markdown-comments/core'
import type { SourceMapping } from './source-mapper'
import { addComment, updateComment, deleteComment, addReply, effectiveStatus, effectiveType } from '@markdown-comments/core'

type PopoverMode = 'create' | 'view'

export class CommentPopover {
  private destroyed = false
  private container: HTMLElement | null = null
  private store: CommentStore
  private mode: PopoverMode | null = null
  private currentComment: CommentData | null = null
  private onEscape = (e: KeyboardEvent) => { if (e.key === 'Escape') this.hide() }
  // If the click target was removed from the DOM (e.g. Edit button replaced actions),
  // don't treat it as click-outside
  private onClickOutside = (e: MouseEvent) => {
    const target = e.target as Node
    if (this.container && target.isConnected && !this.container.contains(target)) this.hide()
  }
  private resizeRaf = 0
  private onResize = () => {
    cancelAnimationFrame(this.resizeRaf)
    this.resizeRaf = requestAnimationFrame(() => {
      if (this.anchorRect) this.position(this.anchorRect)
    })
  }
  private anchorRect: DOMRect | null = null
  // Callback to notify post-processor after content changes
  private onContentChanged: (() => void) | null = null

  constructor(store: CommentStore, onContentChanged?: () => void, private getAuthorOverride?: () => string) {
    this.store = store
    this.onContentChanged = onContentChanged || null
  }

  showCreate(anchorRect: DOMRect, _selectedText: string, context: SourceMapping): void {
    this.hide()
    this.mode = 'create'
    this.anchorRect = anchorRect
    this.container = this.buildCreateDOM(context)
    document.body.appendChild(this.container)
    this.container.classList.add('typora-comment-popover-enter')
    requestAnimationFrame(() => {
      if (this.container) this.container.classList.replace('typora-comment-popover-enter', 'typora-comment-popover-visible')
    })
    this.position(anchorRect)
    this.attachGlobalListeners()
    const textarea = this.container.querySelector('.typora-comment-content') as HTMLTextAreaElement
    textarea?.focus()
  }

  showView(anchorRect: DOMRect, comment: CommentData): void {
    this.hide()
    this.mode = 'view'
    this.currentComment = comment
    this.anchorRect = anchorRect
    this.container = this.buildViewDOM(comment)
    document.body.appendChild(this.container)
    this.container.classList.add('typora-comment-popover-enter')
    requestAnimationFrame(() => {
      if (this.container) this.container.classList.replace('typora-comment-popover-enter', 'typora-comment-popover-visible')
    })
    this.position(anchorRect)
    this.attachGlobalListeners()
  }

  showStacked(anchorRect: DOMRect, comments: CommentData[]): void {
    this.hide()
    this.mode = 'view'
    this.anchorRect = anchorRect
    this.container = document.createElement('div')
    this.container.className = 'typora-comment-popover'
    this.container.setAttribute('role', 'dialog')
    this.container.setAttribute('aria-label', 'Comment')
    const header = document.createElement('div')
    header.className = 'typora-comment-popover-header'

    const label = document.createElement('span')
    label.className = 'typora-comment-stacked-label'
    label.textContent = `${comments.length} comments`
    header.appendChild(label)

    const closeBtn = document.createElement('button')
    closeBtn.className = 'typora-comment-close'
    closeBtn.textContent = '\u00d7'
    closeBtn.setAttribute('aria-label', 'Close')
    closeBtn.addEventListener('click', () => this.hide())
    header.appendChild(closeBtn)

    this.container.appendChild(header)

    const body = document.createElement('div')
    body.className = 'typora-comment-popover-body typora-comment-stacked-body'
    for (const comment of comments) {
      const section = this.buildViewSection(comment)
      body.appendChild(section)
    }
    this.container.appendChild(body)
    document.body.appendChild(this.container)
    this.container.classList.add('typora-comment-popover-enter')
    requestAnimationFrame(() => {
      if (this.container) this.container.classList.replace('typora-comment-popover-enter', 'typora-comment-popover-visible')
    })
    this.position(anchorRect)
    this.attachGlobalListeners()
  }

  hide(): void {
    this.detachGlobalListeners()
    if (this.container) {
      const el = this.container
      this.container = null
      // Attempt fade-out; fall back to immediate removal if no transitions
      const hasTransition = typeof getComputedStyle !== 'undefined' &&
        parseFloat(getComputedStyle(el).transitionDuration) > 0
      if (hasTransition) {
        el.classList.add('typora-comment-popover-exit')
        el.addEventListener('transitionend', () => el.remove(), { once: true })
        setTimeout(() => {
          if (this.destroyed) return
          if (el.parentNode) el.remove()
        }, 200)
      } else {
        el.remove()
      }
    }
    this.mode = null
    this.currentComment = null
    this.anchorRect = null
  }

  destroy(): void {
    this.destroyed = true
    this.detachGlobalListeners()
    if (this.container) {
      this.container.remove()
      this.container = null
    }
    this.mode = null
    this.currentComment = null
    this.anchorRect = null
  }

  get isVisible(): boolean {
    return this.container !== null
  }

  // --- Create mode DOM ---

  private buildCreateDOM(context: SourceMapping): HTMLElement {
    const el = document.createElement('div')
    el.className = 'typora-comment-popover'
    el.setAttribute('role', 'dialog')
    el.setAttribute('aria-label', 'Comment')
    // Safe: no user content interpolated
    el.innerHTML = `
      <div class="typora-comment-popover-header">
        <select class="typora-comment-type-select">
          <option value="comment" selected>Comment</option>
          <option value="suggestion">Suggestion</option>
          <option value="question">Question</option>
          <option value="issue">Issue</option>
          <option value="praise">Praise</option>
        </select>
        <button class="typora-comment-close">\u00d7</button>
      </div>
      <div class="typora-comment-popover-body">
        <textarea class="typora-comment-content" placeholder="Add a comment..."></textarea>
        <details class="typora-comment-reasoning">
          <summary>Add reasoning (optional)</summary>
          <textarea class="typora-comment-reasoning-text" placeholder="Explain your reasoning..."></textarea>
        </details>
      </div>
      <div class="typora-comment-popover-actions">
        <button class="typora-comment-cancel">Cancel</button>
        <button class="typora-comment-submit">Add Comment</button>
      </div>`

    el.querySelector('.typora-comment-close')!.addEventListener('click', () => this.hide())
    el.querySelector('.typora-comment-cancel')!.addEventListener('click', () => this.hide())
    el.querySelector('.typora-comment-submit')!.addEventListener('click', () => this.submitCreate(el, context))

    // Add ARIA labels
    const closeBtn = el.querySelector('.typora-comment-close') as HTMLElement
    closeBtn.setAttribute('aria-label', 'Close')
    const cancelBtn = el.querySelector('.typora-comment-cancel') as HTMLElement
    cancelBtn.setAttribute('aria-label', 'Cancel')
    const submitBtn = el.querySelector('.typora-comment-submit') as HTMLElement
    submitBtn.setAttribute('aria-label', 'Add Comment')

    const textarea = el.querySelector('.typora-comment-content') as HTMLTextAreaElement
    textarea.addEventListener('keydown', (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault()
        this.submitCreate(el, context)
      }
    })

    return el
  }

  private submitCreate(el: HTMLElement, context: SourceMapping): void {
    const content = (el.querySelector('.typora-comment-content') as HTMLTextAreaElement).value.trim()
    if (!content) return

    const type = (el.querySelector('.typora-comment-type-select') as HTMLSelectElement).value as CommentData['type']
    const reasoningEl = el.querySelector('.typora-comment-reasoning-text') as HTMLTextAreaElement
    const reasoning = reasoningEl?.value.trim() || undefined

    const markdown = (window as any).File.editor.getMarkdown()
    // Find the correct occurrence using prefix/suffix disambiguation
    let targetIdx = -1
    let searchFrom = 0
    const matches: number[] = []
    while ((searchFrom = markdown.indexOf(context.targetExact, searchFrom)) !== -1) {
      matches.push(searchFrom)
      searchFrom++
    }
    if (matches.length === 0) {
      this.showWarning(el, 'Target text has been modified. Cannot add comment.')
      return
    }
    if (matches.length === 1) {
      targetIdx = matches[0]
    } else if (context.prefix || context.suffix) {
      let bestMatch = matches[0]
      let bestScore = 0
      for (const idx of matches) {
        const score = (context.prefix && markdown.substring(0, idx).endsWith(context.prefix) ? 1 : 0)
          + (context.suffix && markdown.substring(idx + context.targetExact.length).startsWith(context.suffix) ? 1 : 0)
        if (score > bestScore) { bestScore = score; bestMatch = idx }
      }
      targetIdx = bestMatch
    } else {
      targetIdx = matches[0]
    }

    const id = this.generateId()
    const comment: CommentData = {
      id,
      type: type || 'comment',
      target: {
        exact: context.targetExact,
        prefix: context.prefix || undefined,
        suffix: context.suffix || undefined,
      },
      content,
      ...(reasoning ? { reasoning } : {}),
      created: { timestamp: new Date().toISOString(), author: this.getAuthor() || undefined },
      status: 'open',
    }

    let afterBlockOffset = markdown.indexOf('\n\n', targetIdx + context.targetExact.length)
    if (afterBlockOffset === -1) afterBlockOffset = markdown.length
    // Cross-block invariant: when `targetExact` contains internal `\n\n`
    // separators (multi-block selection), `targetIdx + targetExact.length`
    // already lands at the end of the LAST block in the selection (since
    // `targetExact` is sliced byte-identically from `getMarkdown()` by
    // `mapMultiBlockSelection`). Searching for `\n\n` from there finds the
    // gap AFTER the last block, so the comment's HTML-comment block is
    // inserted after the entire selection — not after the first block.
    // No code change is needed for cross-block; the existing single-block
    // logic Just Works for both cases.

    try {
      const updated = addComment(markdown, comment, afterBlockOffset)
      this.reloadAndHide(updated)
    } catch (e) {
      console.warn('[markdown-comments] Failed to add comment:', e)
      this.showWarning(el, 'Failed to save comment.')
    }
  }

  // --- View mode DOM ---

  private buildViewDOM(comment: CommentData): HTMLElement {
    const el = document.createElement('div')
    el.className = 'typora-comment-popover'
    el.setAttribute('role', 'dialog')
    el.setAttribute('aria-label', 'Comment')

    const header = document.createElement('div')
    header.className = 'typora-comment-popover-header'
    const type = effectiveType(comment)
    const status = effectiveStatus(comment)

    const typeBadge = document.createElement('span')
    typeBadge.className = `typora-comment-type-badge typora-comment-type-${escapeAttr(type)}`
    typeBadge.textContent = typeBadgeText(type)
    header.appendChild(typeBadge)

    const statusBadge = document.createElement('span')
    statusBadge.className = `typora-comment-status-badge typora-comment-status-${escapeAttr(status)}`
    statusBadge.textContent = statusBadgeText(status)
    header.appendChild(statusBadge)

    const closeBtn = document.createElement('button')
    closeBtn.className = 'typora-comment-close'
    closeBtn.textContent = '\u00d7'
    closeBtn.setAttribute('aria-label', 'Close')
    closeBtn.addEventListener('click', () => this.hide())
    header.appendChild(closeBtn)

    el.appendChild(header)

    const body = document.createElement('div')
    body.className = 'typora-comment-popover-body'
    body.appendChild(this.buildCommentBody(comment))
    el.appendChild(body)

    const actions = this.buildViewActions(comment)
    el.appendChild(actions)

    return el
  }

  private buildViewSection(comment: CommentData): HTMLElement {
    const section = document.createElement('div')
    section.className = 'typora-comment-stacked-section'
    section.setAttribute('data-comment-id', comment.id)

    const type = effectiveType(comment)
    const status = effectiveStatus(comment)
    const header = document.createElement('div')
    header.className = 'typora-comment-section-header'

    const typeBadge = document.createElement('span')
    typeBadge.className = `typora-comment-type-badge typora-comment-type-${escapeAttr(type)}`
    typeBadge.textContent = typeBadgeText(type)
    header.appendChild(typeBadge)

    const statusBadge = document.createElement('span')
    statusBadge.className = `typora-comment-status-badge typora-comment-status-${escapeAttr(status)}`
    statusBadge.textContent = statusBadgeText(status)
    header.appendChild(statusBadge)

    section.appendChild(header)
    section.appendChild(this.buildCommentBody(comment))
    section.appendChild(this.buildViewActions(comment))

    return section
  }

  private buildCommentBody(comment: CommentData): HTMLElement {
    const main = document.createElement('div')
    main.className = 'typora-comment-main'

    const contentDiv = document.createElement('div')
    contentDiv.className = 'typora-comment-content-display'
    contentDiv.textContent = comment.content
    main.appendChild(contentDiv)

    if (comment.reasoning) {
      const details = document.createElement('details')
      details.className = 'typora-comment-reasoning'
      details.open = true
      const summary = document.createElement('summary')
      summary.textContent = 'Reasoning'
      details.appendChild(summary)
      const reasoningDiv = document.createElement('div')
      reasoningDiv.className = 'typora-comment-reasoning-text'
      reasoningDiv.textContent = comment.reasoning
      details.appendChild(reasoningDiv)
      main.appendChild(details)
    }

    const meta = document.createElement('div')
    meta.className = 'typora-comment-meta'
    const authorSpan = document.createElement('span')
    authorSpan.className = 'typora-comment-author'
    authorSpan.textContent = comment.created.author || 'unknown'
    meta.appendChild(authorSpan)
    const tsSpan = document.createElement('span')
    tsSpan.className = 'typora-comment-timestamp'
    tsSpan.textContent = formatTimestamp(comment.created.timestamp)
    meta.appendChild(tsSpan)
    main.appendChild(meta)

    if (comment.replies?.length) {
      const repliesDiv = document.createElement('div')
      repliesDiv.className = 'typora-comment-replies'
      for (const reply of comment.replies) {
        repliesDiv.appendChild(this.buildReplyItem(reply, comment))
      }
      main.appendChild(repliesDiv)
    }

    return main
  }

  private buildReplyItem(reply: ReplyData, comment: CommentData): HTMLElement {
    const item = document.createElement('div')
    item.className = 'typora-comment-reply'
    item.setAttribute('data-reply-id', reply.id)

    const content = document.createElement('div')
    content.className = 'typora-comment-reply-content'
    content.textContent = reply.content
    item.appendChild(content)

    const meta = document.createElement('div')
    meta.className = 'typora-comment-reply-meta'
    const authorSpan = document.createElement('span')
    authorSpan.className = 'typora-comment-author'
    authorSpan.textContent = reply.created.author || 'unknown'
    meta.appendChild(authorSpan)
    const tsSpan = document.createElement('span')
    tsSpan.className = 'typora-comment-timestamp'
    tsSpan.textContent = formatTimestamp(reply.created.timestamp)
    meta.appendChild(tsSpan)

    const editBtn = document.createElement('button')
    editBtn.className = 'typora-comment-reply-edit'
    editBtn.textContent = 'Edit'
    editBtn.setAttribute('aria-label', 'Edit')
    editBtn.addEventListener('click', () => this.startEditReply(item, reply, comment))
    meta.appendChild(editBtn)

    const deleteBtn = document.createElement('button')
    deleteBtn.className = 'typora-comment-reply-delete'
    deleteBtn.textContent = 'Delete'
    deleteBtn.setAttribute('aria-label', 'Delete')
    deleteBtn.addEventListener('click', () => this.deleteReply(reply, comment))
    meta.appendChild(deleteBtn)

    item.appendChild(meta)
    return item
  }

  // --- View mode actions ---

  private buildViewActions(comment: CommentData): HTMLElement {
    const actions = document.createElement('div')
    actions.className = 'typora-comment-popover-actions'
    const status = effectiveStatus(comment)

    const editBtn = document.createElement('button')
    editBtn.className = 'typora-comment-edit'
    editBtn.textContent = 'Edit'
    editBtn.setAttribute('aria-label', 'Edit')
    editBtn.addEventListener('click', () => this.startEdit(comment))

    const replyBtn = document.createElement('button')
    replyBtn.className = 'typora-comment-reply-btn'
    replyBtn.textContent = 'Reply'
    replyBtn.setAttribute('aria-label', 'Reply')
    replyBtn.addEventListener('click', () => this.startReply(comment))

    const resolveBtn = document.createElement('button')
    resolveBtn.className = 'typora-comment-resolve'
    resolveBtn.textContent = status === 'resolved' ? 'Unresolve' : 'Resolve'
    resolveBtn.setAttribute('aria-label', status === 'resolved' ? 'Unresolve' : 'Resolve')
    resolveBtn.addEventListener('click', () => this.toggleResolve(comment))

    const archiveBtn = document.createElement('button')
    archiveBtn.className = 'typora-comment-archive'
    archiveBtn.textContent = 'Archive'
    archiveBtn.setAttribute('aria-label', 'Archive')
    archiveBtn.addEventListener('click', () => this.archiveComment(comment))

    const deleteBtn = document.createElement('button')
    deleteBtn.className = 'typora-comment-delete'
    deleteBtn.textContent = 'Delete'
    deleteBtn.setAttribute('aria-label', 'Delete')
    deleteBtn.addEventListener('click', () => this.confirmDelete(comment))

    actions.append(editBtn, replyBtn, resolveBtn, archiveBtn, deleteBtn)
    return actions
  }

  // --- CRUD actions ---

  // Edit mode includes the type dropdown, so a comment's type can be changed
  private startEdit(comment: CommentData): void {
    if (!this.container) return
    const body = this.container.querySelector('.typora-comment-popover-body') || this.container.querySelector(`.typora-comment-stacked-section[data-comment-id="${comment.id}"]`)
    if (!body) return

    const contentDisplay = body.querySelector('.typora-comment-content-display')
    if (!contentDisplay) return

    // Add type selector above textarea
    const editWrapper = document.createElement('div')
    editWrapper.className = 'typora-comment-edit-wrapper'

    const typeSelect = document.createElement('select')
    typeSelect.className = 'typora-comment-type-select'
    for (const t of ['comment', 'suggestion', 'question', 'issue', 'praise']) {
      const opt = document.createElement('option')
      opt.value = t
      opt.textContent = t.charAt(0).toUpperCase() + t.slice(1)
      if (t === effectiveType(comment)) opt.selected = true
      typeSelect.appendChild(opt)
    }
    editWrapper.appendChild(typeSelect)

    const textarea = document.createElement('textarea')
    textarea.className = 'typora-comment-edit-textarea'
    textarea.value = comment.content
    editWrapper.appendChild(textarea)

    contentDisplay.replaceWith(editWrapper)
    textarea.focus()

    const actions = body.querySelector('.typora-comment-popover-actions') || body.closest('.typora-comment-popover')?.querySelector('.typora-comment-popover-actions')
    if (!actions) return
    const origActions = Array.from(actions.childNodes)
    actions.innerHTML = ''

    const saveBtn = document.createElement('button')
    saveBtn.className = 'typora-comment-save'
    saveBtn.textContent = 'Save'
    saveBtn.setAttribute('aria-label', 'Save')
    saveBtn.addEventListener('click', () => {
      const newContent = textarea.value.trim()
      if (!newContent) return
      const newType = typeSelect.value as CommentData['type']
      this.applyUpdate(comment.id, { content: newContent, type: newType })
    })

    const cancelBtn = document.createElement('button')
    cancelBtn.className = 'typora-comment-cancel'
    cancelBtn.textContent = 'Cancel'
    cancelBtn.setAttribute('aria-label', 'Cancel')
    cancelBtn.addEventListener('click', () => {
      const div = document.createElement('div')
      div.className = 'typora-comment-content-display'
      div.textContent = comment.content
      editWrapper.replaceWith(div)
      actions.innerHTML = ''
      origActions.forEach(node => actions.appendChild(node))
    })

    actions.append(saveBtn, cancelBtn)
  }

  private startReply(comment: CommentData): void {
    if (!this.container) return
    const body = this.container.querySelector('.typora-comment-popover-body') || this.container.querySelector(`.typora-comment-stacked-section[data-comment-id="${comment.id}"]`)
    if (!body) return

    if (body.querySelector('.typora-comment-reply-form')) return

    const form = document.createElement('div')
    form.className = 'typora-comment-reply-form'
    const textarea = document.createElement('textarea')
    textarea.className = 'typora-comment-reply-textarea'
    textarea.placeholder = 'Write a reply...'
    form.appendChild(textarea)

    const btns = document.createElement('div')
    btns.className = 'typora-comment-reply-form-actions'

    const submitReply = () => {
      const content = textarea.value.trim()
      if (!content) return
      const replyId = this.generateReplyId(comment)
      const reply: ReplyData = {
        id: replyId,
        content,
        created: { timestamp: new Date().toISOString(), author: this.getAuthor() || undefined },
      }
      const markdown = (window as any).File.editor.getMarkdown()
      try {
        const updated = addReply(markdown, comment.id, reply)
        this.reloadAndHide(updated)
      } catch (e) {
        console.warn('[markdown-comments] Failed to add reply:', e)
        if (this.container) this.showWarning(this.container, 'Failed to save reply.')
      }
    }

    // Enter to submit, Shift+Enter for newline
    textarea.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault()
        submitReply()
      }
    })

    const replyBtn = document.createElement('button')
    replyBtn.className = 'typora-comment-reply-submit'
    replyBtn.textContent = 'Reply'
    replyBtn.setAttribute('aria-label', 'Reply')
    replyBtn.addEventListener('click', submitReply)

    const cancelBtn = document.createElement('button')
    cancelBtn.className = 'typora-comment-cancel'
    cancelBtn.textContent = 'Cancel'
    cancelBtn.setAttribute('aria-label', 'Cancel')
    cancelBtn.addEventListener('click', () => form.remove())

    btns.append(replyBtn, cancelBtn)
    form.appendChild(btns)
    body.appendChild(form)
    textarea.focus()
  }

  private startEditReply(item: HTMLElement, reply: ReplyData, comment: CommentData): void {
    const contentEl = item.querySelector('.typora-comment-reply-content')
    if (!contentEl) return

    const textarea = document.createElement('textarea')
    textarea.className = 'typora-comment-reply-edit-textarea'
    textarea.value = reply.content
    contentEl.replaceWith(textarea)
    textarea.focus()

    const meta = item.querySelector('.typora-comment-reply-meta')
    if (!meta) return
    const origMeta = Array.from(meta.childNodes)
    meta.innerHTML = ''

    const saveBtn = document.createElement('button')
    saveBtn.textContent = 'Save'
    saveBtn.setAttribute('aria-label', 'Save')
    saveBtn.addEventListener('click', () => {
      const newContent = textarea.value.trim()
      if (!newContent) return
      const updatedReplies = (comment.replies || []).map(r =>
        r.id === reply.id ? { ...r, content: newContent } : r
      )
      this.applyUpdate(comment.id, { replies: updatedReplies })
    })

    const cancelBtn = document.createElement('button')
    cancelBtn.textContent = 'Cancel'
    cancelBtn.setAttribute('aria-label', 'Cancel')
    cancelBtn.addEventListener('click', () => {
      const div = document.createElement('div')
      div.className = 'typora-comment-reply-content'
      div.textContent = reply.content
      textarea.replaceWith(div)
      meta.innerHTML = ''
      origMeta.forEach(node => meta.appendChild(node))
    })

    meta.append(saveBtn, cancelBtn)
  }

  private deleteReply(reply: ReplyData, comment: CommentData): void {
    if (!confirm('Delete this reply?')) return
    const updatedReplies = (comment.replies || []).filter(r => r.id !== reply.id)
    this.applyUpdate(comment.id, { replies: updatedReplies })
  }

  private toggleResolve(comment: CommentData): void {
    const newStatus = effectiveStatus(comment) === 'resolved' ? 'open' : 'resolved'
    this.applyUpdate(comment.id, { status: newStatus })
  }

  private archiveComment(comment: CommentData): void {
    this.applyUpdate(comment.id, { status: 'archived' })
  }

  private confirmDelete(comment: CommentData): void {
    if (!confirm('Delete this comment? This cannot be undone.')) return
    const markdown = (window as any).File.editor.getMarkdown()
    try {
      const updated = deleteComment(markdown, comment.id)
      this.reloadAndHide(updated)
    } catch (e) {
      console.warn('[markdown-comments] Failed to delete comment:', e)
    }
  }

  private applyUpdate(commentId: string, updates: Partial<CommentData>): void {
    const markdown = (window as any).File.editor.getMarkdown()
    try {
      const updated = updateComment(markdown, commentId, updates)
      this.reloadAndHide(updated)
    } catch (e) {
      console.warn('[markdown-comments] Failed to update comment:', e)
    }
  }

  // Typora may not re-trigger process() after reloadContent, so we
  // force a reprocess after a short delay to let the DOM rebuild.
  private reloadAndHide(updatedMarkdown: string): void {
    try {
      ;(window as any).File.reloadContent(updatedMarkdown, false, true, false, true)
    } catch (e) {
      console.warn('[markdown-comments] Failed to save:', e)
    }
    this.hide()
    setTimeout(() => {
      if (this.destroyed) return
      this.onContentChanged?.()
    }, 200)
  }

  // --- Positioning ---

  private position(anchorRect: DOMRect): void {
    if (!this.container) return
    const style = this.container.style
    style.position = 'fixed'
    style.maxWidth = '400px'
    style.maxHeight = '500px'
    style.zIndex = '99999'

    const popoverWidth = Math.min(400, window.innerWidth - 20)
    const popoverHeight = this.container.offsetHeight || 200

    let top = anchorRect.bottom + 8
    let left = anchorRect.left + (anchorRect.width / 2) - (popoverWidth / 2)

    if (top + popoverHeight > window.innerHeight - 10) {
      top = anchorRect.top - popoverHeight - 8
    }

    left = Math.max(10, Math.min(left, window.innerWidth - popoverWidth - 10))
    top = Math.max(10, top)

    style.top = `${top}px`
    style.left = `${left}px`
  }

  // --- Helpers ---

  private generateId(): string {
    const existing = this.store.getComments().map(c => parseInt(c.data.id, 10)).filter(n => !isNaN(n))
    return String(existing.length > 0 ? Math.max(...existing) + 1 : 1)
  }

  private generateReplyId(comment: CommentData): string {
    const replies = comment.replies || []
    const nums = replies.map(r => {
      const parts = r.id.split('|')
      return parseInt(parts[parts.length - 1], 10)
    }).filter(n => !isNaN(n))
    const next = nums.length > 0 ? Math.max(...nums) + 1 : 1
    return `${comment.id}|${next}`
  }

  private showWarning(el: HTMLElement, message: string): void {
    let warning = el.querySelector('.typora-comment-warning')
    if (!warning) {
      warning = document.createElement('div')
      warning.className = 'typora-comment-warning'
      el.querySelector('.typora-comment-popover-body')?.appendChild(warning)
    }
    warning.textContent = message
  }

  private attachGlobalListeners(): void {
    document.addEventListener('keydown', this.onEscape)
    setTimeout(() => {
      if (this.destroyed) return
      document.addEventListener('click', this.onClickOutside)
    }, 0)
    window.addEventListener('resize', this.onResize)
  }

  private detachGlobalListeners(): void {
    cancelAnimationFrame(this.resizeRaf)
    document.removeEventListener('keydown', this.onEscape)
    document.removeEventListener('click', this.onClickOutside)
    window.removeEventListener('resize', this.onResize)
  }

  private getAuthor(): string {
    return this.getAuthorOverride?.() ?? ''
  }
}

// --- Utilities ---

function escapeAttr(text: string): string {
  return text.replace(/[^a-z0-9-]/g, '')
}

function formatTimestamp(ts: string): string {
  try {
    const d = new Date(ts)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  } catch {
    return ts
  }
}

function typeBadgeText(type: string): string {
  const icons: Record<string, string> = {
    comment: '\ud83d\udcac', suggestion: '\ud83d\udca1', question: '\u2753',
    issue: '\u26a0\ufe0f', praise: '\u2b50',
  }
  return `${icons[type] || icons.comment} ${type.charAt(0).toUpperCase() + type.slice(1)}`
}

function statusBadgeText(status: string): string {
  if (status === 'resolved') return '\u2713 Resolved'
  if (status === 'archived') return 'Archived'
  return 'Open'
}
