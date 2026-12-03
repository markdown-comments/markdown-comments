// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import type { ParsedComment } from "./types.js";
import { parseComments } from "./comment-parser.js";

type ChangeListener = () => void;

/** Reactive store that caches parsed comments and notifies listeners on change. */
export class CommentStore {
  private comments: ParsedComment[] = [];
  private lastMd = "";
  private lastJson = "";
  private listeners = new Set<ChangeListener>();

  /** Re-parse comments from Markdown, notifying listeners only if data changed. */
  refresh(markdown: string): void {
    if (markdown === this.lastMd) return;
    this.lastMd = markdown;
    const comments = parseComments(markdown);
    const json = JSON.stringify(comments.map((c: ParsedComment) => c.data));
    // Offsets must stay in step with lastMd. `json` serializes only `c.data`, not
    // sourceOffset/sourceLength, so gating this assignment on the json comparison left
    // stale offsets whenever an edit moved a comment without changing its payload, for
    // example editing a heading above it. getUnanchored() then sliced the new document
    // at the old positions and could strip the wrong span.
    this.comments = comments;
    if (json !== this.lastJson) {
      this.lastJson = json;
      for (const fn of this.listeners) fn();
    }
  }

  /** Return all parsed comments. */
  getComments(): ParsedComment[] { return this.comments; }

  /** Find a comment by its unique id. */
  getById(id: string): ParsedComment | undefined {
    return this.comments.find((c: ParsedComment) => c.data.id === id);
  }

  /** Filter comments by effective status (comments without an explicit status default to "open"). */
  getByStatus(status: "open" | "resolved" | "archived"): ParsedComment[] {
    return this.comments.filter((c: ParsedComment) => {
      const s = c.data.status;
      return (s === "resolved" || s === "archived" ? s : "open") === status;
    });
  }

  /** Return comments whose target text no longer appears in the document body. */
  getUnanchored(): ParsedComment[] {
    let stripped = this.lastMd;
    const sorted = [...this.comments].sort((a: ParsedComment, b: ParsedComment) => b.sourceOffset - a.sourceOffset);
    for (const c of sorted) {
      stripped = stripped.substring(0, c.sourceOffset) + stripped.substring(c.sourceOffset + c.sourceLength);
    }
    return this.comments.filter((c: ParsedComment) => !stripped.includes(c.data.target.exact));
  }

  /** Subscribe to comment changes. Returns an unsubscribe function. */
  onChange(fn: ChangeListener): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }
}
