// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { ItemView, WorkspaceLeaf, setIcon } from "obsidian";
import { CommentData, effectiveStatus, effectiveType } from "@markdown-comments/core";
import { classSlug } from "./comment-popover";

export const COMMENT_SIDEBAR_VIEW_TYPE = "markdown-comments-sidebar";

const TYPE_ICONS: Record<string, string> = {
  comment: "message-square",
  suggestion: "lightbulb",
  question: "help-circle",
  issue: "alert-triangle",
  praise: "star",
};

export class CommentSidebarView extends ItemView {
  private comments: CommentData[] = [];
  private orphanedIds: Set<string> = new Set();
  private onCommentClick: (commentId: string) => void;
  private onResolve: (commentId: string) => void;
  private onArchive: (commentId: string) => void;
  private onDelete: (commentId: string) => void;
  private filters = { type: "all", status: "all" };

  constructor(
    leaf: WorkspaceLeaf,
    onCommentClick: (commentId: string) => void,
    onResolve: (commentId: string) => void,
    onArchive: (commentId: string) => void,
    onDelete: (commentId: string) => void
  ) {
    super(leaf);
    this.onCommentClick = onCommentClick;
    this.onResolve = onResolve;
    this.onArchive = onArchive;
    this.onDelete = onDelete;
  }

  getViewType(): string {
    return COMMENT_SIDEBAR_VIEW_TYPE;
  }

  getDisplayText(): string {
    return "Comments";
  }

  getIcon(): string {
    return "message-square";
  }

  async onOpen() {
    this.render();
  }

  updateComments(comments: CommentData[], orphanedIds: Set<string>) {
    this.comments = comments;
    this.orphanedIds = orphanedIds;
    this.render();
  }

  private render() {
    const container = this.containerEl.children[1];
    if (!container) return;
    container.empty();
    container.addClass("mc-sidebar");

    // Filters
    const filterBar = container.createDiv("mc-sidebar-filters");
    
    const typeSelect = filterBar.createEl("select");
    ["all", "comment", "suggestion", "question", "issue", "praise"].forEach(t => {
      const opt = typeSelect.createEl("option", { value: t });
      opt.textContent = t === "all" ? "All types" : t;
      if (t === this.filters.type) opt.selected = true;
    });
    typeSelect.addEventListener("change", () => {
      this.filters.type = typeSelect.value;
      this.render();
    });

    const statusSelect = filterBar.createEl("select");
    ["all", "open", "resolved", "archived"].forEach(s => {
      const opt = statusSelect.createEl("option", { value: s });
      opt.textContent = s === "all" ? "All statuses" : s;
      if (s === this.filters.status) opt.selected = true;
    });
    statusSelect.addEventListener("change", () => {
      this.filters.status = statusSelect.value;
      this.render();
    });

    // Comment list
    const list = container.createDiv("mc-sidebar-list");
    
    const filtered = this.comments.filter(c => {
      if (this.filters.type !== "all" && effectiveType(c) !== this.filters.type) return false;
      if (this.filters.status !== "all" && effectiveStatus(c) !== this.filters.status) return false;
      return true;
    });

    if (filtered.length === 0) {
      const empty = list.createDiv("mc-sidebar-empty");
      empty.textContent = "No comments";
      return;
    }

    filtered.forEach(comment => {
      const isOrphaned = this.orphanedIds.has(comment.id);
      const commentStatus = effectiveStatus(comment);
      const item = list.createDiv("mc-sidebar-item");
      if (isOrphaned) item.addClass("mc-sidebar-item-orphaned");
      item.setAttribute("data-comment-id", comment.id);

      // Header
      const header = item.createDiv("mc-sidebar-item-header");
      const iconEl = header.createSpan("mc-sidebar-item-icon");
      setIcon(iconEl, TYPE_ICONS[effectiveType(comment)] || "message-square");
      
      if (isOrphaned) {
        const orphanBadge = header.createSpan("mc-sidebar-item-status mc-status-orphaned");
        orphanBadge.textContent = "orphaned";
      }

      const status = header.createSpan("mc-sidebar-item-status");
      status.textContent = commentStatus;
      // Slugged as in highlightClasses, so the class name is always one classList.add accepts.
      status.addClass(`mc-status-${classSlug(commentStatus)}`);

      // Target text with context
      const target = item.createDiv("mc-sidebar-item-target");
      const prefix = comment.target.prefix;
      const suffix = comment.target.suffix;
      const exact = comment.target.exact.substring(0, 50) + (comment.target.exact.length > 50 ? "…" : "");
      if (prefix) {
        const prefixEl = target.createSpan("mc-sidebar-target-context");
        prefixEl.textContent = "…" + prefix.substring(Math.max(0, prefix.length - 30));
      }
      const exactEl = target.createSpan("mc-sidebar-target-exact");
      exactEl.textContent = exact;
      if (suffix) {
        const suffixEl = target.createSpan("mc-sidebar-target-context");
        suffixEl.textContent = suffix.substring(0, 30) + "…";
      }
      // Content
      const content = item.createDiv("mc-sidebar-item-content");
      content.textContent = comment.content.substring(0, 100) + (comment.content.length > 100 ? "..." : "");

      // Meta
      const meta = item.createDiv("mc-sidebar-item-meta");
      const author = comment.created.author || "Unknown";
      const date = new Date(comment.created.timestamp).toLocaleDateString();
      meta.textContent = `${author} • ${date}`;

      // Replies
      if (comment.replies && comment.replies.length > 0) {
        const repliesContainer = item.createDiv("mc-sidebar-item-replies");
        const repliesHeader = repliesContainer.createDiv("mc-sidebar-replies-header");
        repliesHeader.textContent = `${comment.replies.length} ${comment.replies.length === 1 ? 'reply' : 'replies'}`;
        
        comment.replies.forEach(reply => {
          const replyItem = repliesContainer.createDiv("mc-sidebar-reply");
          const replyContent = replyItem.createDiv("mc-sidebar-reply-content");
          replyContent.textContent = reply.content.substring(0, 80) + (reply.content.length > 80 ? "..." : "");
          
          const replyMeta = replyItem.createDiv("mc-sidebar-reply-meta");
          const replyAuthor = reply.created.author || "Unknown";
          const replyDate = new Date(reply.created.timestamp).toLocaleDateString();
          replyMeta.textContent = `${replyAuthor} • ${replyDate}`;
        });
      }

      // Actions
      const actions = item.createDiv("mc-sidebar-item-actions");
      
      if (!isOrphaned) {
        const jumpBtn = actions.createEl("button");
        jumpBtn.textContent = "Jump";
        jumpBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          e.preventDefault();
          this.onCommentClick(comment.id);
        });
      }

      if (commentStatus !== "resolved" && commentStatus !== "archived") {
        const resolveBtn = actions.createEl("button");
        resolveBtn.textContent = "Resolve";
        resolveBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          e.preventDefault();
          this.onResolve(comment.id);
        });
      }

      if (commentStatus !== "archived") {
        const archiveBtn = actions.createEl("button");
        archiveBtn.textContent = "Archive";
        archiveBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          e.preventDefault();
          this.onArchive(comment.id);
        });
      }

      const deleteBtn = actions.createEl("button");
      deleteBtn.textContent = "Delete";
      deleteBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        e.preventDefault();
        this.onDelete(comment.id);
      });

      // Only jump when clicking the item itself, not the action buttons
      item.addEventListener("click", (e) => {
        const target = e.target as HTMLElement;
        if (target.tagName === "BUTTON" || target.closest(".mc-sidebar-item-actions")) {
          return; // Don't jump if clicking a button
        }
        this.onCommentClick(comment.id);
      });
    });
  }
}
