// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { Plugin, MarkdownView, Notice, WorkspaceLeaf, type Editor } from "obsidian";
import type { EditorView } from "@codemirror/view";
import { MCSettings, DEFAULT_SETTINGS, MCSettingTab } from "./settings";
import { promptForAuthorNameSafely } from "./author-prompt";
import { commentHighlighter, commentGutter, commentHider, commentBlockGuard, commentIdsAtClick } from "./editor-extension";
import { CommentPopover } from "./comment-popover";
import { CommentStore } from "@markdown-comments/core";
import { CommentSidebarView, COMMENT_SIDEBAR_VIEW_TYPE } from "./comment-sidebar";
import { parseComments, resolveTargets, updateComment, deleteComment } from "@markdown-comments/core";

export default class MarkdownCommentsPlugin extends Plugin {
  settings: MCSettings = DEFAULT_SETTINGS;
  private popover!: CommentPopover;
  private store = new CommentStore();
  private sidebarView?: CommentSidebarView;
  private isUpdatingSidebar = false;
  private lastActiveMarkdownView?: MarkdownView;

  async onload() {
    await this.loadSettings();

    document.documentElement.style.setProperty("--mc-opacity", String(this.settings.highlightOpacity));

    this.popover = new CommentPopover(
      (newMd) => this.applyMarkdown(newMd),
      () => this.getActiveMarkdown(),
      () => {
        void promptForAuthorNameSafely(this.settings, () => this.saveSettings());
        return this.settings.authorName;
      }
    );

    // CM6 editor extensions
    this.registerEditorExtension(commentHider);
    this.registerEditorExtension(commentBlockGuard);
    this.registerEditorExtension(
      commentHighlighter(
        () => ({ showResolved: this.settings.showResolved, showArchived: this.settings.showArchived }),
        this.store
      )
    );
    this.registerEditorExtension(
      commentGutter(
        (ids, event) => this.popover.showForComments(ids, event),
        () => ({ showResolved: this.settings.showResolved, showArchived: this.settings.showArchived }),
        this.store
      )
    );

    this.registerDomEvent(document, "click", (e: MouseEvent) => this.onDocumentClick(e));

    // Gutter "+" button on text selection
    const gutterBtn = document.createElement("button");
    gutterBtn.className = "mc-gutter-add-btn";
    gutterBtn.textContent = "+";
    gutterBtn.title = "Add Comment";
    gutterBtn.style.display = "none";
    document.body.appendChild(gutterBtn);

    let savedSel: { text: string; offset: number; prefix: string; suffix: string; x: number; y: number } | null = null;

    const updateGutterBtn = () => {
      const view = this.app.workspace.getActiveViewOfType(MarkdownView);
      if (!view || this.popover.isVisible) { gutterBtn.style.display = "none"; return; }
      const editor = view.editor;
      const sel = editor.getSelection();
      if (!sel) { gutterBtn.style.display = "none"; return; }
      // @ts-ignore
      const cm = (editor as any).cm as import("@codemirror/view").EditorView | undefined;
      if (!cm) { gutterBtn.style.display = "none"; return; }
      const from = editor.posToOffset(editor.getCursor("from"));
      const coords = cm.coordsAtPos(from);
      if (!coords) { gutterBtn.style.display = "none"; return; }
      const md = editor.getValue();
      const cursor = editor.getCursor("to");
      const lines = md.split("\n");
      let offset = 0;
      for (let i = 0; i <= cursor.line; i++) offset += (lines[i] ?? "").length + 1;
      for (let i = cursor.line + 1; i < lines.length; i++) {
        if ((lines[i] ?? "").trim() === "") break;
        offset += (lines[i] ?? "").length + 1;
      }
      savedSel = {
        text: sel, offset,
        prefix: md.substring(Math.max(0, from - 50), from),
        suffix: md.substring(from + sel.length, from + sel.length + 50),
        x: coords.left, y: coords.bottom,
      };
      const cmRect = cm.dom.getBoundingClientRect();
      gutterBtn.style.display = "flex";
      gutterBtn.style.top = `${coords.top}px`;
      gutterBtn.style.left = `${cmRect.left - 30}px`;
    };

    gutterBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!savedSel) return;
      gutterBtn.style.display = "none";
      this.popover.showCreate(savedSel.x, savedSel.y, savedSel.text, savedSel.offset, savedSel.prefix, savedSel.suffix);
    });

    this.registerDomEvent(document, "mouseup", () => setTimeout(updateGutterBtn, 10));
    this.registerDomEvent(document, "keyup", updateGutterBtn);
    this.register(() => gutterBtn.remove());

    // Command: Add comment on selection
    this.addCommand({
      id: "add-comment",
      name: "Add comment on selection",
      checkCallback: (checking: boolean) => {
        const markdownView = this.app.workspace.getActiveViewOfType(MarkdownView);
        if (!markdownView) return false;
        if (checking) return true;

        const editor = markdownView.editor;
        const sel = editor.getSelection();
        if (!sel) {
          new Notice("Select text first, then use Cmd+Option+C");
          return true;
        }

        const md = editor.getValue();
        const cursor = editor.getCursor("to");
        const lines = md.split("\n");
        let offset = 0;
        for (let i = 0; i <= cursor.line; i++) offset += (lines[i] ?? "").length + 1;
        for (let i = cursor.line + 1; i < lines.length; i++) {
          if ((lines[i] ?? "").trim() === "") break;
          offset += (lines[i] ?? "").length + 1;
        }

        const selFrom = editor.posToOffset(editor.getCursor("from"));
        const prefix = md.substring(Math.max(0, selFrom - 50), selFrom);
        const suffix = md.substring(selFrom + sel.length, selFrom + sel.length + 50);

        // Get position from CM6 editor view
        let x = 300, y = 200;
        // @ts-ignore — access internal CM editor for coordsAtPos
        const cm = (editor as any).cm as import("@codemirror/view").EditorView | undefined;
        if (cm) {
          const coords = cm.coordsAtPos(selFrom + sel.length);
          if (coords) {
            x = coords.left;
            y = coords.bottom;
          }
        }

        this.popover.showCreate(x, y, sel, offset, prefix, suffix);
        return true;
      },
    });

    // Command: Toggle comment visibility
    this.addCommand({
      id: "toggle-comments",
      name: "Toggle comment visibility",
      callback: () => {
        document.body.classList.toggle("mc-hidden");
      },
    });

    // Command: Next comment
    this.addCommand({
      id: "next-comment",
      name: "Next comment",
      callback: () => this.navigateComment(1),
    });

    // Command: Previous comment
    this.addCommand({
      id: "prev-comment",
      name: "Previous comment",
      callback: () => this.navigateComment(-1),
    });

    this.addSettingTab(new MCSettingTab(this.app, this));

    // Register sidebar view
    this.registerView(
      COMMENT_SIDEBAR_VIEW_TYPE,
      (leaf) => {
        this.sidebarView = new CommentSidebarView(
          leaf,
          (commentId) => this.jumpToComment(commentId),
          (commentId) => this.resolveCommentFromSidebar(commentId),
          (commentId) => this.archiveCommentFromSidebar(commentId),
          (commentId) => this.deleteCommentFromSidebar(commentId)
        );
        return this.sidebarView;
      }
    );

    // Command: Toggle sidebar
    this.addCommand({
      id: "toggle-sidebar",
      name: "Toggle comments sidebar",
      callback: () => this.toggleSidebar(),
    });

    // Update sidebar when file changes or content changes
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => this.onActiveLeafChange(leaf))
    );
    
    // Debounced update on editor changes to avoid excessive updates while typing
    let updateTimeout: NodeJS.Timeout | null = null;
    this.registerEvent(
      this.app.workspace.on("editor-change", (editor) => {
        if (updateTimeout) clearTimeout(updateTimeout);
        updateTimeout = setTimeout(() => {
          const view = this.app.workspace.getActiveViewOfType(MarkdownView);
          if (view && view.editor === editor) {
            this.lastActiveMarkdownView = view;
            this.updateSidebar();
          }
        }, 300);
      })
    );
  }

  onunload() {
    this.popover?.destroy();
    this.app.workspace.getLeavesOfType(COMMENT_SIDEBAR_VIEW_TYPE).forEach(leaf => leaf.detach());
    document.documentElement.style.removeProperty("--mc-opacity");
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  refreshEditors() {
    // Force CM6 to rebuild decorations by triggering a view update
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.view instanceof MarkdownView) {
        // @ts-ignore — access internal CM editor
        const cm = (leaf.view.editor as any)?.cm as import("@codemirror/view").EditorView | undefined;
        if (cm) cm.dispatch({ effects: [] }); // empty dispatch triggers update
      }
    });
  }

  private onDocumentClick(e: MouseEvent): void {
    const target = e.target as HTMLElement;
    const highlight = target.closest(".mc-highlight") as HTMLElement | null;
    if (highlight) {
      const ids = highlight.getAttribute("data-comment-ids");
      if (ids) this.popover.showForComments(ids.split(","), e);
      return;
    }

    // Fallback: check if click is inside the editor at a position covered by a comment target
    // (handles cases where Decoration.mark is not rendered, e.g. table cells in Live Preview)
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view) return;
    const cm = editorViewOf(view.editor);
    if (!cm) return;
    const hitIds = commentIdsAtClick(cm, e, this.settings.showResolved, this.settings.showArchived, this.store);
    if (hitIds.length > 0) this.popover.showForComments(hitIds, e);
  }

  private navigateComment(direction: 1 | -1): void {
    // Collect unique comment highlights, deduplicating by first comment ID
    const allHighlights = Array.from(document.querySelectorAll(".mc-highlight[data-comment-ids]")) as HTMLElement[];
    const seen = new Set<string>();
    const navigable: Array<{ el: HTMLElement; ids: string[] }> = [];
    for (const el of allHighlights) {
      const ids = (el.getAttribute("data-comment-ids") || "").split(",");
      const key = ids[0]!;
      if (seen.has(key)) continue;
      seen.add(key);
      navigable.push({ el, ids });
    }
    if (navigable.length === 0) return;

    // Find closest to viewport center
    const viewCenter = window.innerHeight / 2;
    let currentIdx = 0;
    let minDist = Infinity;
    for (let i = 0; i < navigable.length; i++) {
      const rect = navigable[i]!.el.getBoundingClientRect();
      const dist = Math.abs(rect.top + rect.height / 2 - viewCenter);
      if (dist < minDist) { minDist = dist; currentIdx = i; }
    }

    const nextIdx = (currentIdx + direction + navigable.length) % navigable.length;
    const target = navigable[nextIdx]!;
    target.el.scrollIntoView({ behavior: "smooth", block: "center" });
    // Wait for scroll to settle before positioning popover
    setTimeout(() => {
      const rect = target.el.getBoundingClientRect();
      this.popover.showForComments(target.ids, new MouseEvent("click", {
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2,
      }));
    }, 300);
  }

  /** Cache the focused document. Staleness is getValidView's job, not this handler's. */
  private onActiveLeafChange(leaf: WorkspaceLeaf | null): void {
    if (leaf?.view instanceof MarkdownView) {
      this.lastActiveMarkdownView = leaf.view;
      this.updateSidebar();
    }
  }

  private getValidView(): MarkdownView | undefined {
    const cached = this.lastActiveMarkdownView;
    if (cached && cached.leaf?.view === cached) return cached;
    this.lastActiveMarkdownView = undefined;
    return this.app.workspace.getActiveViewOfType(MarkdownView) ?? undefined;
  }

  private getActiveMarkdown(): string {
    const view = this.getValidView();
    return view?.editor?.getValue() || "";
  }

  private applyMarkdown(newMd: string): void {
    const view = this.getValidView();
    if (!view) return;
    const editor = view.editor;

    applyMarkdownWithScrollPreservation(editor, newMd);
  }

  private async toggleSidebar() {
    const existing = this.app.workspace.getLeavesOfType(COMMENT_SIDEBAR_VIEW_TYPE);
    if (existing.length > 0) {
      existing.forEach(leaf => leaf.detach());
    } else {
      const leaf = this.app.workspace.getRightLeaf(false);
      if (leaf) {
        await leaf.setViewState({
          type: COMMENT_SIDEBAR_VIEW_TYPE,
          active: true,
        });
        this.updateSidebar();
      }
    }
  }

  private updateSidebar() {
    if (!this.sidebarView) return;
    const md = this.getActiveMarkdown();
    if (!md) {
      this.sidebarView.updateComments([], new Set());
      return;
    }
    const parsed = parseComments(md);
    const comments = parsed.map(c => c.data);
    
    const resolved = resolveTargets(parsed, md);
    const orphanedIds = new Set<string>();
    for (const c of comments) {
      if (!resolved.has(c.id)) orphanedIds.add(c.id);
    }
    
    this.sidebarView.updateComments(comments, orphanedIds);
  }

  private jumpToComment(commentId: string) {
    const view = this.getValidView();
    if (!view) {
      console.warn("[mc] Jump to comment failed, no Markdown view is open:", commentId);
      return;
    }

    const md = view.editor.getValue();
    const parsed = parseComments(md);
    const comment = parsed.find(c => c.data.id === commentId);
    if (!comment) {
      console.warn("[mc] Jump to comment failed, the note has no comment with this id:", commentId);
      return;
    }

    // Resolve the target to find the actual highlighted text location
    const resolved = resolveTargets(parsed, md);
    const target = resolved.get(commentId);
    
    if (target) {
      // Focus the Markdown view first
      this.app.workspace.setActiveLeaf(view.leaf, { focus: false });
      
      // Scroll to the target text location (not the comment block)
      const pos = view.editor.offsetToPos(target.sourceOffset);
      view.editor.setCursor(pos);
      view.editor.scrollIntoView({ from: pos, to: pos }, true);

      // Show popover after scrolling
      setTimeout(() => {
        this.popover.showForComments([commentId], new MouseEvent("click", {
          clientX: window.innerWidth / 2,
          clientY: window.innerHeight / 3,
        }));
      }, 150);
    } else {
      // Orphaned comment — show popover centred horizontally and a third of the way down the viewport
      this.popover.showForComments([commentId], new MouseEvent("click", {
        clientX: window.innerWidth / 2,
        clientY: window.innerHeight / 3,
      }));
    }
  }

  private resolveCommentFromSidebar(commentId: string) {
    this.setCommentStatus(commentId, "resolved");
  }

  private archiveCommentFromSidebar(commentId: string) {
    this.setCommentStatus(commentId, "archived");
  }

  private setCommentStatus(commentId: string, status: "resolved" | "archived") {
    const view = this.getValidView();
    if (!view) return;
    
    const md = view.editor.getValue();
    const newMd = updateComment(md, commentId, { status });
    
    applyMarkdownWithScrollPreservation(view.editor, newMd);
    setTimeout(() => this.updateSidebar(), 100);
  }

  private deleteCommentFromSidebar(commentId: string) {
    const view = this.getValidView();
    if (!view) {
      console.warn("[mc] Delete comment failed, no Markdown view is open:", commentId);
      return;
    }
    
    const md = view.editor.getValue();
    const newMd = deleteComment(md, commentId);
    
    // Apply to the tracked view
    applyMarkdownWithScrollPreservation(view.editor, newMd);
    
    // Force immediate sidebar update after action
    setTimeout(() => this.updateSidebar(), 100);
  }
}

/** Obsidian's Editor wraps a CodeMirror view as `cm`, which its type definitions do not declare. */
function editorViewOf(editor: Editor): EditorView | undefined {
  return (editor as Editor & { cm?: EditorView }).cm;
}

interface EditorLike {
  getCursor(): unknown;
  getScrollInfo(): { left: number; top: number };
  setValue(value: string): void;
  setCursor(cursor: unknown): void;
  scrollTo(left: number, top: number): void;
}

export function applyMarkdownWithScrollPreservation(editor: EditorLike, newMd: string): void {
  const cursor = editor.getCursor();
  const scrollInfo = editor.getScrollInfo();
  editor.setValue(newMd);
  editor.setCursor(cursor);
  editor.scrollTo(scrollInfo.left, scrollInfo.top);
}
