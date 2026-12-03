// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { EditorView, ViewPlugin, ViewUpdate, Decoration, DecorationSet, BlockInfo, gutter, GutterMarker, keymap } from "@codemirror/view";
import { RangeSetBuilder, StateField, Prec, EditorState, type Transaction } from "@codemirror/state";
import {
  effectiveStatus,
  effectiveType,
  resolveTargets,
  segmentOverlaps,
  parseComments,
  type CommentStore,
  type ParsedComment,
  type ResolvedTarget,
} from "@markdown-comments/core";
import { classSlug } from "./comment-popover";

export type CommentClickHandler = (commentIds: string[], event: MouseEvent) => void;

/** Live Preview renders a table widget asynchronously, so its cells do not exist yet during update(). */
const TABLE_RENDER_DELAY_MS = 60;

const TABLE_DELIMITER_ROW = /^[\s:|-]*-[\s:|-]*$/;

/** A table inside a callout or blockquote carries a `>` prefix on every row, nested as `>>` or `> >`. */
const BLOCKQUOTE_PREFIX = /^(\s*>)+\s*/;

interface VisibleComment {
  id: string;
  offset: number;
  length: number;
  type: string;
  status: string;
}

class CommentGutterMarker extends GutterMarker {
  constructor(readonly commentIds: string[], readonly onClick: CommentClickHandler) { super(); }

  eq(other: CommentGutterMarker): boolean {
    return other.commentIds.join(",") === this.commentIds.join(",");
  }

  toDOM(): HTMLElement {
    const btn = document.createElement("span");
    btn.className = "mc-comment-gutter-marker";
    btn.setAttribute("aria-label", `${this.commentIds.length} comment(s)`);
    btn.innerHTML = `<svg viewBox="0 0 16 16" width="12" height="12"><path d="M2 2h12v9H5l-3 3V2z" fill="currentColor"/></svg>`;
    // Without this, pressing the marker also moves the editor selection.
    btn.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); });
    btn.addEventListener("click", (e) => { e.stopPropagation(); this.onClick(this.commentIds, e); });
    return btn;
  }
}

interface ResolvedDocument {
  comments: ParsedComment[];
  targets: Map<string, ResolvedTarget>;
}

/** One parse-and-resolve per document. EditorState is immutable, so a change gets a fresh entry. */
const resolveCache = new WeakMap<EditorState, ResolvedDocument>();

function resolveDocument(state: EditorState, store: CommentStore): ResolvedDocument {
  const cached = resolveCache.get(state);
  if (cached) return cached;

  const doc = state.doc.toString();
  store.refresh(doc);
  const comments = store.getComments();
  const resolved: ResolvedDocument = { comments, targets: resolveTargets(comments, doc) };
  resolveCache.set(state, resolved);
  return resolved;
}

/**
 * Class names for a highlighted range or table cell, in the order the stylesheet expects.
 * A modifier is omitted when its value reduces to nothing, as in badge().
 * Exported for testing.
 */
export function highlightClasses(type: string, status: string): string[] {
  // Slugged because the values come from the document, and a space would make classList.add throw.
  const typeSlug = classSlug(type);
  const statusSlug = classSlug(status);
  const classes = ["mc-highlight"];
  if (typeSlug) classes.push(`mc-type-${typeSlug}`);
  if (statusSlug) classes.push(`mc-status-${statusSlug}`);
  return classes;
}

function visibleComments(state: EditorState, showResolved: boolean, showArchived: boolean, store: CommentStore): VisibleComment[] {
  const { comments, targets } = resolveDocument(state, store);

  const visible: VisibleComment[] = [];
  for (const comment of comments) {
    const status = effectiveStatus(comment.data);
    if (status === "resolved" && !showResolved) continue;
    if (status === "archived" && !showArchived) continue;

    const resolved = targets.get(comment.data.id);
    if (!resolved) continue;

    visible.push({
      id: comment.data.id,
      offset: resolved.sourceOffset,
      length: resolved.sourceLength,
      type: effectiveType(comment.data),
      status,
    });
  }
  return visible;
}

/** The parts of an EditorView that commentIdsAtClick reads. */
export interface ClickedEditor {
  dom: HTMLElement;
  state: EditorState;
  posAtCoords(coords: { x: number; y: number }): number | null;
}

/**
 * The comments whose target covers a click that landed in the editor but not on a highlight,
 * as happens on a table cell in Live Preview. Only comments the highlights show qualify, so a
 * comment hidden by the Show resolved or Show archived setting never opens.
 */
export function commentIdsAtClick(
  view: ClickedEditor,
  event: MouseEvent,
  showResolved: boolean,
  showArchived: boolean,
  store: CommentStore
): string[] {
  if (!view.dom.contains(event.target as Node | null)) return [];
  const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
  if (pos === null) return [];
  return visibleComments(view.state, showResolved, showArchived, store)
    .filter((comment) => pos >= comment.offset && pos < comment.offset + comment.length)
    .map((comment) => comment.id);
}

function buildDecorations(
  state: EditorState,
  showResolved: boolean,
  showArchived: boolean,
  store: CommentStore
): DecorationSet {
  const { comments, targets } = resolveDocument(state, store);
  const builder = new RangeSetBuilder<Decoration>();

  // Collect resolved ranges for segment overlap processing
  const ranges: Array<{ start: number; end: number; commentId: string; type: string; status: string }> = [];

  for (const comment of comments) {
    const status = effectiveStatus(comment.data);
    if (status === "resolved" && !showResolved) continue;
    if (status === "archived" && !showArchived) continue;

    const resolved = targets.get(comment.data.id);
    if (!resolved) continue;

    ranges.push({
      start: resolved.sourceOffset,
      end: resolved.sourceOffset + resolved.sourceLength,
      commentId: comment.data.id,
      type: effectiveType(comment.data),
      status,
    });
  }

  // Split overlapping ranges into non-overlapping segments
  const segments = segmentOverlaps(ranges);

  for (const seg of segments) {
    const primaryRange = ranges.find(r => r.commentId === seg.commentIds[0]);
    const type = primaryRange?.type || "comment";
    const status = primaryRange?.status || "open";

    builder.add(
      seg.start,
      seg.end,
      Decoration.mark({
        class: highlightClasses(type, status).join(" "),
        attributes: { "data-comment-ids": seg.commentIds.join(",") },
      })
    );
  }

  return builder.finish();
}

/**
 * Marker column for commented lines. A gutter marker survives Live Preview replacing
 * a line's content with a widget, which an inline Decoration.widget does not.
 */
export function commentGutter(
  onClick: CommentClickHandler,
  getSettings: () => { showResolved: boolean; showArchived: boolean },
  store: CommentStore
) {
  return gutter({
    class: "mc-comment-gutter",

    markers(view) {
      const s = getSettings();
      const idsByLineStart = new Map<number, string[]>();

      for (const comment of visibleComments(view.state, s.showResolved, s.showArchived, store)) {
        const lineStart = view.state.doc.lineAt(comment.offset).from;
        if (!idsByLineStart.has(lineStart)) idsByLineStart.set(lineStart, []);
        idsByLineStart.get(lineStart)!.push(comment.id);
      }

      const builder = new RangeSetBuilder<GutterMarker>();
      for (const lineStart of [...idsByLineStart.keys()].sort((a, b) => a - b)) {
        builder.add(lineStart, lineStart, new CommentGutterMarker(idsByLineStart.get(lineStart)!, onClick));
      }
      return builder.finish();
    },

    // CM6 only consults markers() for blocks with a text component, so a block replaced
    // by a widget (a rendered table) is reachable only through this hook.
    widgetMarker(view, _widget, block) {
      const s = getSettings();
      const ids = visibleComments(view.state, s.showResolved, s.showArchived, store)
        .filter((comment) => comment.offset >= block.from && comment.offset <= block.to)
        .map((comment) => comment.id);
      return ids.length ? new CommentGutterMarker(ids, onClick) : null;
    },
  });
}

/** Strip a callout/blockquote row prefix, reporting how many characters were removed. */
export function stripBlockquote(row: string): { text: string; prefixLength: number } {
  const prefixLength = BLOCKQUOTE_PREFIX.exec(row)?.[0].length ?? 0;
  return { text: row.slice(prefixLength), prefixLength };
}

/** A pipe is escaped only by an odd-length run of backslashes, so `\\|` is a delimiter. */
function isEscaped(text: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === "\\"; i--) backslashes++;
  return backslashes % 2 === 1;
}

// Exported for testing
export function columnAt(row: string, offsetInRow: number): number {
  const { text, prefixLength } = stripBlockquote(row);
  const offset = offsetInRow - prefixLength;
  const hasLeadingPipe = /^\s*\|/.test(text);
  let pipes = 0;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text[i] === "|" && !isEscaped(text, i)) pipes++;
  }
  return Math.max(0, hasLeadingPipe ? pipes - 1 : pipes);
}

/**
 * Tint the rendered cells of commented table rows.
 *
 * Live Preview replaces a table's source range with a widget, leaving Decoration.mark
 * with no text to attach to. Each comment's resolved offset is mapped to one cell, so
 * the same text appearing in two tables cannot mark both.
 */
function markTableCells(view: EditorView, showResolved: boolean, showArchived: boolean, store: CommentStore): void {
  const tables = Array.from(view.dom.querySelectorAll("table"));
  if (!tables.length) return;

  for (const stale of Array.from(view.dom.querySelectorAll<HTMLTableCellElement>("td[data-comment-ids], th[data-comment-ids]"))) {
    stale.className = stale.className.split(/\s+/).filter((c) => c && !c.startsWith("mc-")).join(" ");
    stale.removeAttribute("data-comment-ids");
    stale.style.removeProperty("background-color");
  }

  const comments = visibleComments(view.state, showResolved, showArchived, store);
  if (!comments.length) return;

  for (const table of tables) {
    let block: BlockInfo;
    try {
      block = view.lineBlockAt(view.posAtDOM(table));
    } catch {
      continue;
    }

    const rows = view.state.doc.sliceString(block.from, block.to).split("\n");
    const delimiterRow = rows.findIndex((row) => TABLE_DELIMITER_ROW.test(stripBlockquote(row).text));
    if (delimiterRow < 1) continue;

    const sourceRows: Array<{ text: string; index: number; start: number }> = [];
    let rowStart = block.from;
    rows.forEach((text, index) => {
      sourceRows.push({ text, index, start: rowStart });
      rowStart += text.length + 1;
    });

    const commentsByCell = new Map<HTMLTableCellElement, VisibleComment[]>();
    for (const comment of comments) {
      if (comment.offset < block.from || comment.offset > block.to) continue;

      const source = sourceRows.find((row) => comment.offset >= row.start && comment.offset <= row.start + row.text.length);
      if (!source) continue;

      // The delimiter row is not rendered: the row above it is the header, and every
      // row below it shifts up by one.
      const renderedRow = source.index === delimiterRow - 1 ? 0 : source.index > delimiterRow ? source.index - delimiterRow : -1;
      if (renderedRow < 0) continue;

      const cell = table.rows[renderedRow]?.cells[columnAt(source.text, comment.offset - source.start)];
      if (!cell) continue;

      if (!commentsByCell.has(cell)) commentsByCell.set(cell, []);
      commentsByCell.get(cell)!.push(comment);
    }

    for (const [cell, cellComments] of commentsByCell) {
      const [primary] = cellComments;
      if (!primary) continue;
      cell.classList.add(...highlightClasses(primary.type, primary.status));
      cell.setAttribute("data-comment-ids", cellComments.map((c) => c.id).join(","));
      // Inline: a theme's own th background outranks any class selector the plugin can write.
      cell.style.setProperty("background-color", "var(--mc-tint)");
    }
  }
}

/** The longest newline separator addComment writes in front of a block. */
const BLOCK_SEPARATOR_NEWLINES = 2;

// Exported for testing
export function calculateHideRanges(doc: string, comments: Array<{ sourceOffset: number; sourceLength: number }>): Array<{ from: number; to: number }> {
  const ranges: Array<{ from: number; to: number }> = [];
  for (const comment of comments) {
    let from = comment.sourceOffset;
    const to = comment.sourceOffset + comment.sourceLength;
    // Hide the separator addComment wrote, leaving any newline the user typed above it
    // visible. Trailing newlines keep the following content's own separation.
    for (let n = 0; n < BLOCK_SEPARATOR_NEWLINES && from > 0 && doc[from - 1] === "\n"; n++) from--;
    ranges.push({ from, to });
  }
  return ranges.sort((a, b) => a.from - b.from);
}

function buildHideDecorations(doc: string): DecorationSet {
  const comments = parseComments(doc);
  const builder = new RangeSetBuilder<Decoration>();
  const ranges = calculateHideRanges(doc, comments);
  for (const r of ranges) builder.add(r.from, r.to, Decoration.replace({}));
  return builder.finish();
}

export const commentHider = StateField.define<DecorationSet>({
  create(state) {
    return buildHideDecorations(state.doc.toString());
  },
  update(value, tr) {
    if (tr.docChanged) {
      return buildHideDecorations(tr.newDoc.toString());
    }
    return value;
  },
  provide(field) {
    return [
      EditorView.decorations.from(field),
      // Keeps cursor motion out of a block's interior. An edit made from a caret at a block's
      // edge can still reach inside, and commentBlockGuard covers the deletes and moves that do.
      // Other edits are not checked.
      EditorView.atomicRanges.of((view) => view.state.field(field, false) ?? Decoration.none),
    ];
  },
});

/**
 * The edit a delete keypress should make when the caret is on a hidden block's edge: the
 * character beyond the block, so clearing blank lines removes a blank line. Null when the
 * keypress is aimed elsewhere. A block at the document edge has nothing beyond it, so the
 * caret moves and nothing is removed.
 *
 * Exported for testing.
 */
export function calculateDeleteAtBlockEdge(
  cursor: number,
  forward: boolean,
  block: { from: number; to: number },
  docLength: number
): { from: number; to: number; anchor: number } | null {
  if (forward) {
    if (block.from !== cursor) return null;
    if (block.to >= docLength) return { from: docLength, to: docLength, anchor: block.from };
    return { from: block.to, to: block.to + 1, anchor: block.from };
  }
  if (block.to !== cursor) return null;
  if (block.from === 0) return { from: 0, to: 0, anchor: block.to };
  return { from: block.from - 1, to: block.from, anchor: block.from - 1 };
}

/** The edit that calculateDeleteAtBlockEdge gives for a caret on the edge of any hidden block. */
function deleteAtHiddenBlockEdge(state: EditorState, cursor: number, forward: boolean): ReturnType<typeof calculateDeleteAtBlockEdge> {
  const hidden = state.field(commentHider, false);
  if (!hidden) return null;

  let action: ReturnType<typeof calculateDeleteAtBlockEdge> = null;
  hidden.between(cursor - 1, cursor + 1, (from, to) => {
    action = action ?? calculateDeleteAtBlockEdge(cursor, forward, { from, to }, state.doc.length);
    return action ? false : undefined;
  });
  return action;
}

function guardDelete(view: EditorView, forward: boolean): boolean {
  const cursor = view.state.selection.main;
  if (!cursor.empty) return false;

  const action = deleteAtHiddenBlockEdge(view.state, cursor.from, forward);
  if (!action) return false;

  const { from, to, anchor } = action;
  view.dispatch({
    changes: from === to ? undefined : { from, to },
    selection: { anchor },
    userEvent: "delete",
    scrollIntoView: true,
  });
  return true;
}

/**
 * The hidden blocks that a transaction's changes reach inside, as from and to pairs in the start
 * document. A block that a non-empty selection overlaps is left out, because the user chose it.
 */
function reachedHiddenBlocks(tr: Transaction): number[] {
  const hidden = tr.startState.field(commentHider, false);
  if (!hidden) return [];
  const selected = tr.startState.selection.ranges.filter((range) => !range.empty);

  const reached: number[] = [];
  tr.changes.iterChangedRanges((fromA, toA) => {
    hidden.between(fromA, toA, (from, to) => {
      const lastTo = reached[reached.length - 1];
      // between() also reports blocks that only touch the change, and a block reached by two
      // changes is reported twice.
      if (from >= toA || to <= fromA || (lastTo !== undefined && from < lastTo)) return;
      if (selected.some((range) => range.from < to && range.to > from)) return;
      reached.push(from, to);
    });
  });
  return reached;
}

/**
 * Word, line and other deletes widen a deletion that would end inside an atomic range out to
 * the range's far edge, which takes a whole hidden block with it. This drops the part of any
 * such delete that falls inside a hidden block and keeps the rest. A cut from an empty
 * selection takes whole lines and is trimmed the same way, so the clipboard can hold block text
 * that stays in the document.
 */
const hiddenBlockDeleteFilter = EditorState.changeFilter.of((tr) => {
  if (!tr.isUserEvent("delete")) return true;
  const reached = reachedHiddenBlocks(tr);
  return reached.length > 0 ? reached : true;
});

/** Whether the range from `from` to `to` holds any text of a hidden block. */
function overlapsHiddenBlock(state: EditorState, from: number, to: number): boolean {
  let overlaps = false;
  state.field(commentHider, false)?.between(from, to, (blockFrom, blockTo) => {
    if (blockFrom < to && blockTo > from) overlaps = true;
    return overlaps ? false : undefined;
  });
  return overlaps;
}

/**
 * A move, such as a character transpose or a line swap, takes text out of one place and puts it
 * in another, so dropping only the part inside a block would leave the rest moved. A move that
 * reaches inside a block is dropped whole, and the selection stays where it was.
 *
 * A forward delete from a block's near edge reaches only into the block, so the change filter
 * leaves that cursor nothing to remove. This filter adds a delete of the character beyond the
 * block for each such cursor, as Delete does, alongside whatever the other cursors remove. A
 * cursor whose delete already reaches beyond the block keeps it, and the added delete falls
 * inside it. When the character beyond belongs to another hidden block, as it does when one
 * block directly follows another, nothing is added, which is also what Delete does there. The
 * added delete does not pass through the change filter, so the check is made here.
 */
const hiddenBlockEditFilter = EditorState.transactionFilter.of((tr) => {
  if (tr.isUserEvent("move")) return reachedHiddenBlocks(tr).length > 0 ? {} : tr;
  if (!tr.isUserEvent("delete.forward")) return tr;

  const state = tr.startState;
  const changes = state.selection.ranges.flatMap((range) => {
    const action = range.empty ? deleteAtHiddenBlockEdge(state, range.head, true) : null;
    if (!action || action.from === action.to || overlapsHiddenBlock(state, action.from, action.to)) return [];
    return [{ from: action.from, to: action.to }];
  });
  return changes.length > 0 ? [tr, { changes }] : tr;
});

/**
 * A comment block is invisible, so the deletes and moves made from a caret leave it whole.
 * Backspace and Delete at a block's edge remove the character beyond it, and so does any other
 * forward delete from the near edge. A delete that reaches further, such as a word or line
 * delete, still removes the text it reaches outside hidden blocks. A move that reaches inside a
 * block, such as a transpose or a line swap at its edge, does nothing. A block that a non-empty
 * selection overlaps is left to the edit, because the user chose it. Deleting a comment stays a
 * deliberate action through the sidebar or popover, which replace the document without a delete
 * or move user event.
 */
export const commentBlockGuard = [
  Prec.highest(
    keymap.of([
      { key: "Backspace", run: (view) => guardDelete(view, false) },
      { key: "Delete", run: (view) => guardDelete(view, true) },
    ])
  ),
  hiddenBlockDeleteFilter,
  hiddenBlockEditFilter,
];

export function commentHighlighter(getSettings: () => { showResolved: boolean; showArchived: boolean }, store: CommentStore) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      private tableMarkTimer: number | null = null;

      constructor(readonly view: EditorView) {
        const s = getSettings();
        this.decorations = buildDecorations(view.state, s.showResolved, s.showArchived, store);
        this.scheduleTableMarking();
      }

      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged) {
          const s = getSettings();
          this.decorations = buildDecorations(update.state, s.showResolved, s.showArchived, store);
        }
        this.scheduleTableMarking();
      }

      destroy() {
        if (this.tableMarkTimer !== null) window.clearTimeout(this.tableMarkTimer);
      }

      private scheduleTableMarking() {
        if (this.tableMarkTimer !== null) window.clearTimeout(this.tableMarkTimer);
        this.tableMarkTimer = window.setTimeout(() => {
          this.tableMarkTimer = null;
          const s = getSettings();
          markTableCells(this.view, s.showResolved, s.showArchived, store);
        }, TABLE_RENDER_DELAY_MS);
      }
    },
    { decorations: (v) => v.decorations }
  );
}
