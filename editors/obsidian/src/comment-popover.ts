// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import type { CommentData, ParsedComment, ReplyData } from "@markdown-comments/core";
import { effectiveStatus, effectiveType, parseComments } from "@markdown-comments/core";
import { addComment, updateComment, deleteComment, addReply } from "@markdown-comments/core";

const TYPE_EMOJI: Record<string, string> = {
  comment: "💬",
  suggestion: "💡",
  question: "❓",
  issue: "⚠️",
  praise: "⭐",
};

function formatTime(ts: string): string {
  try {
    return new Date(ts).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  } catch {
    return ts;
  }
}

function genId(): string {
  return Math.random().toString(36).substring(2, 10);
}

/**
 * Reduce a value from a comment payload, such as its `type` or `status`, to lowercase
 * alphanumerics and hyphens so it can be used as a class-name suffix. The result may be
 * empty, and callers omit the class in that case.
 */
export function classSlug(value: string): string {
  return String(value).toLowerCase().replace(/[^a-z0-9-]/g, "");
}

/**
 * Build a badge span whose text and modifier class are both safe for values that came
 * from a document. The span carries `baseClass` and `${modifierPrefix}-${suffix}`, where
 * the suffix is `slug` reduced to lowercase alphanumerics and hyphens so a crafted `type`
 * or `status` cannot break out of the class attribute or add classes of its own. The
 * modifier is omitted when nothing survives that reduction, and the label is assigned as
 * text rather than markup.
 *
 * The modifier prefix is passed separately from the base class because styles.css keys
 * the type colours and status styling on `mc-type-<type>` and `mc-status-<status>`.
 */
export function badge(baseClass: string, modifierPrefix: string, slug: string, label: string): HTMLSpanElement {
  const el = document.createElement("span");
  const suffix = classSlug(slug);
  el.className = suffix ? `${baseClass} ${modifierPrefix}-${suffix}` : baseClass;
  el.textContent = label;
  return el;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export class CommentPopover {
  private el: HTMLElement;
  private onMutate: (newMarkdown: string) => void;
  private getMarkdown: () => string;
  private getAuthor: () => string;
  private lastX = 0;
  private lastY = 0;
  private currentCommentIds: string[] = [];
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  private onResize = () => { if (this.isVisible) this.position(this.lastX, this.lastY); };
  private onMousedown = (e: MouseEvent) => {
    if (this.el.style.display !== "none" && !this.el.contains(e.target as Node)) {
      this.hide();
    }
  };

  constructor(
    onMutate: (newMarkdown: string) => void,
    getMarkdown: () => string,
    getAuthor: () => string
  ) {
    this.onMutate = onMutate;
    this.getMarkdown = getMarkdown;
    this.getAuthor = getAuthor;
    this.el = document.createElement("div");
    this.el.className = "mc-popover";
    this.el.style.display = "none";
    document.body.appendChild(this.el);

    document.addEventListener("mousedown", this.onMousedown);
    window.addEventListener("resize", this.onResize);
  }

  get isVisible(): boolean {
    return this.el.style.display !== "none";
  }

  hide(): void {
    if (this.hideTimer) { clearTimeout(this.hideTimer); this.hideTimer = null; }
    this.el.classList.add("mc-popover-exit");
    this.hideTimer = setTimeout(() => {
      this.hideTimer = null;
      this.el.style.display = "none";
      this.el.classList.remove("mc-popover-exit", "mc-popover-visible");
    }, 150);
  }

  /** If multiple comments are shown, re-render in place; otherwise hide. */
  private refreshOrHide(): void {
    if (this.currentCommentIds.length > 1) {
      this.refresh();
    } else {
      this.hide();
    }
  }

  private refresh(): void {
    const md = this.getMarkdown();
    const comments = parseComments(md);
    const matched = this.currentCommentIds
      .map((id) => comments.find((c) => c.data.id === id))
      .filter(Boolean) as ParsedComment[];
    if (matched.length === 0) { this.hide(); return; }

    this.el.innerHTML = "";
    if (matched.length > 1) {
      const header = document.createElement("div");
      header.className = "mc-stacked-header";
      header.textContent = `${matched.length} comments`;
      this.el.appendChild(header);
    }
    for (const pc of matched) {
      this.el.appendChild(this.renderComment(pc));
    }
    // The new content may be a different size, so clamp it to the window again.
    this.position(this.lastX, this.lastY);
  }

  destroy(): void {
    if (this.hideTimer) { clearTimeout(this.hideTimer); this.hideTimer = null; }
    document.removeEventListener("mousedown", this.onMousedown);
    window.removeEventListener("resize", this.onResize);
    this.el.remove();
  }

  showForComments(commentIds: string[], anchorEvent: MouseEvent): void {
    if (this.hideTimer) { clearTimeout(this.hideTimer); this.hideTimer = null; }
    this.currentCommentIds = commentIds;
    const md = this.getMarkdown();
    const comments = parseComments(md);
    const matched = commentIds.map((id) => comments.find((c) => c.data.id === id)).filter(Boolean) as ParsedComment[];
    if (matched.length === 0) return;

    this.el.innerHTML = "";
    if (matched.length > 1) {
      const header = document.createElement("div");
      header.className = "mc-stacked-header";
      header.textContent = `${matched.length} comments`;
      this.el.appendChild(header);
    }
    for (const pc of matched) {
      this.el.appendChild(this.renderComment(pc));
    }

    this.el.style.display = "block";
    this.el.classList.remove("mc-popover-exit");
    this.el.classList.add("mc-popover-visible");
    this.position(anchorEvent.clientX, anchorEvent.clientY);
  }

  showCreate(x: number, y: number, selectedText: string, insertOffset: number, prefix: string, suffix: string): void {
    if (this.hideTimer) { clearTimeout(this.hideTimer); this.hideTimer = null; }
    this.el.innerHTML = "";

    const form = document.createElement("div");
    form.className = "mc-create-form";

    const typeSelect = document.createElement("select");
    typeSelect.className = "mc-type-select";
    for (const t of ["comment", "suggestion", "question", "issue", "praise"]) {
      const opt = document.createElement("option");
      opt.value = t;
      opt.textContent = `${TYPE_EMOJI[t]} ${t}`;
      typeSelect.appendChild(opt);
    }
    form.appendChild(typeSelect);

    const textarea = document.createElement("textarea");
    textarea.className = "mc-textarea";
    textarea.placeholder = "Write a comment… (Enter to submit, Shift+Enter for new line)";
    textarea.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        submitBtn.click();
      }
    });
    form.appendChild(textarea);

    const actions = document.createElement("div");
    actions.className = "mc-form-actions";

    const submitBtn = document.createElement("button");
    submitBtn.className = "mc-submit";
    submitBtn.textContent = "Comment";
    submitBtn.addEventListener("click", () => {
      if (!textarea.value.trim()) return;
      const comment: CommentData = {
        id: genId(),
        type: typeSelect.value as CommentData["type"],
        target: { exact: selectedText, prefix: prefix.slice(-50), suffix: suffix.slice(0, 50) },
        content: textarea.value.trim(),
        created: { timestamp: new Date().toISOString(), author: this.getAuthor() || undefined },
      };
      const newMd = addComment(this.getMarkdown(), comment, insertOffset);
      this.onMutate(newMd);
      this.hide();
    });

    const cancelBtn = document.createElement("button");
    cancelBtn.textContent = "Cancel";
    cancelBtn.addEventListener("click", () => this.hide());

    actions.appendChild(cancelBtn);
    actions.appendChild(submitBtn);
    form.appendChild(actions);
    this.el.appendChild(form);

    this.el.style.display = "block";
    this.el.classList.remove("mc-popover-exit");
    this.el.classList.add("mc-popover-visible");
    this.position(x, y);
    textarea.focus();
  }

  private renderComment(pc: ParsedComment): HTMLElement {
    const { data } = pc;
    const section = document.createElement("div");
    section.className = "mc-comment-section";

    // Header
    const header = document.createElement("div");
    header.className = "mc-header";
    const type = effectiveType(data);
    const status = effectiveStatus(data);
    // `type` and `status` come from the comment payload in the document, which may be
    // untrusted, so they are set as text and their class suffixes are reduced to a safe
    // character set rather than interpolated into innerHTML. The Typora plugin does the
    // same thing with escapeAttr, and the VS Code webview renders through React.
    header.appendChild(badge("mc-type-badge", "mc-type", type, `${TYPE_EMOJI[type] || "\u{1F4AC}"} ${type}`));
    if (status !== "open") {
      header.appendChild(document.createTextNode(" "));
      header.appendChild(badge("mc-status-badge", "mc-status", status, status));
    }
    section.appendChild(header);

    // Content
    const body = document.createElement("div");
    body.className = "mc-body";
    body.textContent = data.content;
    section.appendChild(body);

    // Reasoning
    if (data.reasoning) {
      const details = document.createElement("details");
      details.className = "mc-reasoning";
      details.innerHTML = `<summary>Reasoning</summary><div class="mc-reasoning-text">${escapeHtml(data.reasoning)}</div>`;
      section.appendChild(details);
    }

    // Meta
    const meta = document.createElement("div");
    meta.className = "mc-meta";
    meta.textContent = `${data.created.author || "unknown"} · ${formatTime(data.created.timestamp)}`;
    section.appendChild(meta);

    // Replies
    if (data.replies?.length) {
      const repliesEl = document.createElement("div");
      repliesEl.className = "mc-replies";
      for (const r of data.replies) {
        repliesEl.appendChild(this.buildReplyItem(r, data));
      }
      section.appendChild(repliesEl);
    }

    // Actions
    const actions = document.createElement("div");
    actions.className = "mc-actions";

    actions.appendChild(this.actionBtn("Edit", () => this.startEdit(section, data)));
    actions.appendChild(this.actionBtn("Reply", () => this.showReplyForm(section, data.id)));

    if (status === "open") {
      actions.appendChild(this.actionBtn("Resolve", () => this.mutateStatus(data.id, "resolved")));
    } else if (status === "resolved") {
      actions.appendChild(this.actionBtn("Reopen", () => this.mutateStatus(data.id, "open")));
      actions.appendChild(this.actionBtn("Archive", () => this.mutateStatus(data.id, "archived")));
    }

    actions.appendChild(this.actionBtn("Delete", () => {
      this.onMutate(deleteComment(this.getMarkdown(), data.id));
      this.currentCommentIds = this.currentCommentIds.filter(id => id !== data.id);
      this.refreshOrHide();
    }));

    section.appendChild(actions);
    return section;
  }

  private buildReplyItem(reply: ReplyData, comment: CommentData): HTMLElement {
    const item = document.createElement("div");
    item.className = "mc-reply";

    const content = document.createElement("div");
    content.className = "mc-reply-content";
    content.textContent = reply.content;
    item.appendChild(content);

    const meta = document.createElement("div");
    meta.className = "mc-reply-meta";
    const info = document.createElement("span");
    info.textContent = `${reply.created.author || "unknown"} · ${formatTime(reply.created.timestamp)}`;
    meta.appendChild(info);
    meta.appendChild(this.actionBtn("Edit", () => this.startEditReply(item, reply, comment)));
    meta.appendChild(this.actionBtn("Delete", () => this.deleteReply(reply, comment)));
    item.appendChild(meta);

    return item;
  }

  private startEditReply(item: HTMLElement, reply: ReplyData, comment: CommentData): void {
    const contentEl = item.querySelector(".mc-reply-content");
    if (!contentEl) return;

    const textarea = document.createElement("textarea");
    textarea.className = "mc-textarea";
    textarea.value = reply.content;
    contentEl.replaceWith(textarea);
    textarea.focus();

    const meta = item.querySelector(".mc-reply-meta");
    if (!meta) return;
    const origMeta = Array.from(meta.childNodes);
    meta.innerHTML = "";

    const save = this.actionBtn("Save", () => {
      const newContent = textarea.value.trim();
      if (!newContent) return;
      const updatedReplies = (comment.replies || []).map(r =>
        r.id === reply.id ? { ...r, content: newContent } : r
      );
      this.onMutate(updateComment(this.getMarkdown(), comment.id, { replies: updatedReplies }));
      this.refreshOrHide();
    });
    const cancel = this.actionBtn("Cancel", () => {
      const div = document.createElement("div");
      div.className = "mc-reply-content";
      div.textContent = reply.content;
      textarea.replaceWith(div);
      meta.innerHTML = "";
      origMeta.forEach(n => meta.appendChild(n));
    });
    meta.append(save, cancel);
  }

  private deleteReply(reply: ReplyData, comment: CommentData): void {
    const updatedReplies = (comment.replies || []).filter(r => r.id !== reply.id);
    this.onMutate(updateComment(this.getMarkdown(), comment.id, { replies: updatedReplies }));
    this.refreshOrHide();
  }

  private startEdit(section: HTMLElement, data: CommentData): void {
    const body = section.querySelector(".mc-body");
    if (!body) return;

    const wrapper = document.createElement("div");
    wrapper.className = "mc-edit-wrapper";

    const typeSelect = document.createElement("select");
    typeSelect.className = "mc-type-select";
    for (const t of ["comment", "suggestion", "question", "issue", "praise"]) {
      const opt = document.createElement("option");
      opt.value = t;
      opt.textContent = `${TYPE_EMOJI[t]} ${t}`;
      if (t === effectiveType(data)) opt.selected = true;
      typeSelect.appendChild(opt);
    }
    wrapper.appendChild(typeSelect);

    const textarea = document.createElement("textarea");
    textarea.className = "mc-textarea";
    textarea.value = data.content;
    wrapper.appendChild(textarea);

    body.replaceWith(wrapper);
    textarea.focus();

    const actions = section.querySelector(".mc-actions");
    if (!actions) return;
    const origActions = Array.from(actions.childNodes);
    actions.innerHTML = "";

    const save = this.actionBtn("Save", () => {
      const content = textarea.value.trim();
      if (!content) return;
      this.onMutate(updateComment(this.getMarkdown(), data.id, {
        content,
        type: typeSelect.value as CommentData["type"],
      }));
      this.refreshOrHide();
    });
    save.className = "mc-submit";
    const cancel = this.actionBtn("Cancel", () => {
      const div = document.createElement("div");
      div.className = "mc-body";
      div.textContent = data.content;
      wrapper.replaceWith(div);
      actions.innerHTML = "";
      origActions.forEach(n => actions.appendChild(n));
    });
    actions.append(save, cancel);
  }

  private showReplyForm(section: HTMLElement, commentId: string): void {
    const existing = section.querySelector(".mc-reply-form");
    if (existing) { (existing.querySelector("textarea") as HTMLTextAreaElement)?.focus(); return; }

    const form = document.createElement("div");
    form.className = "mc-reply-form";
    const ta = document.createElement("textarea");
    ta.className = "mc-textarea";
    ta.placeholder = "Write a reply… (Enter to submit, Shift+Enter for new line)";
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        send.click();
      }
    });
    form.appendChild(ta);

    const btns = document.createElement("div");
    btns.className = "mc-form-actions";
    const send = document.createElement("button");
    send.className = "mc-submit";
    send.textContent = "Reply";
    send.addEventListener("click", () => {
      if (!ta.value.trim()) return;
      const reply: ReplyData = {
        id: `${commentId}|${genId()}`,
        content: ta.value.trim(),
        created: { timestamp: new Date().toISOString(), author: this.getAuthor() || undefined },
      };
      this.onMutate(addReply(this.getMarkdown(), commentId, reply));
      this.refreshOrHide();
    });
    const cancel = document.createElement("button");
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", () => form.remove());
    btns.appendChild(cancel);
    btns.appendChild(send);
    form.appendChild(btns);
    section.appendChild(form);
    ta.focus();
  }

  private mutateStatus(commentId: string, status: string): void {
    this.onMutate(updateComment(this.getMarkdown(), commentId, { status } as Partial<CommentData>));
    this.refreshOrHide();
  }

  private actionBtn(label: string, onClick: () => void): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.textContent = label;
    btn.addEventListener("click", onClick);
    return btn;
  }

  private position(x: number, y: number): void {
    this.lastX = x;
    this.lastY = y;
    const pad = 8;
    this.el.style.left = "0";
    this.el.style.top = "0";
    const rect = this.el.getBoundingClientRect();
    let left = x + pad;
    let top = y + pad;
    if (left + rect.width > window.innerWidth - pad) left = x - rect.width - pad;
    if (top + rect.height > window.innerHeight - pad) top = y - rect.height - pad;
    this.el.style.left = `${Math.max(pad, left)}px`;
    this.el.style.top = `${Math.max(pad, top)}px`;
  }
}
