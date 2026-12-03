// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
// Includes code that is Copyright (C) 2018-2021 by Marijn Haverbeke <marijn@haverbeke.berlin> and others. Licensed under the MIT License.

import { EditorSelection, EditorState, findClusterBreak, type Transaction } from "@codemirror/state";
import { addComment, deleteComment, parseComments, type CommentData } from "@markdown-comments/core";
import {
  calculateHideRanges,
  columnAt,
  stripBlockquote,
  calculateDeleteAtBlockEdge,
  commentHider,
  commentBlockGuard,
} from "../src/editor-extension";

describe("columnAt", () => {
  const row = "| Metric | Owner |";

  it("resolves the first cell", () => {
    expect(columnAt(row, row.indexOf("Metric"))).toBe(0);
  });

  it("resolves a later cell", () => {
    expect(columnAt(row, row.indexOf("Owner"))).toBe(1);
  });

  it("handles a row with no leading pipe", () => {
    const noLeadingPipe = "Metric | Owner";
    expect(columnAt(noLeadingPipe, noLeadingPipe.indexOf("Owner"))).toBe(1);
  });

  it("ignores escaped pipes inside a cell", () => {
    const escaped = "| a \\| b | Owner |";
    expect(columnAt(escaped, escaped.indexOf("Owner"))).toBe(1);
  });

  it("treats a pipe after an escaped backslash as a delimiter", () => {
    const escapedBackslash = "| a \\\\| Owner |";
    expect(columnAt(escapedBackslash, escapedBackslash.indexOf("Owner"))).toBe(1);
  });

  it("resolves cells in a callout table row", () => {
    const callout = "> | Metric | Owner |";
    expect(columnAt(callout, callout.indexOf("Metric"))).toBe(0);
    expect(columnAt(callout, callout.indexOf("Owner"))).toBe(1);
  });

  it("resolves cells in a nested callout table row", () => {
    const spaced = "> > | Metric | Owner |";
    expect(columnAt(spaced, spaced.indexOf("Owner"))).toBe(1);

    const contiguous = ">> | Metric | Owner |";
    expect(columnAt(contiguous, contiguous.indexOf("Owner"))).toBe(1);
  });

  it("never returns a negative column", () => {
    expect(columnAt("| a |", 0)).toBe(0);
  });
});

describe("stripBlockquote", () => {
  it("leaves an ordinary row untouched", () => {
    expect(stripBlockquote("| a | b |")).toEqual({ text: "| a | b |", prefixLength: 0 });
  });

  it("strips a callout prefix", () => {
    expect(stripBlockquote("> | a | b |")).toEqual({ text: "| a | b |", prefixLength: 2 });
  });

  it("strips a nested blockquote prefix", () => {
    expect(stripBlockquote(">> |---|---|")).toEqual({ text: "|---|---|", prefixLength: 3 });
  });

  it("strips a spaced nested blockquote prefix", () => {
    expect(stripBlockquote("> > |---|---|")).toEqual({ text: "|---|---|", prefixLength: 4 });
  });
});

describe("calculateHideRanges", () => {
  it("should preserve newlines after comment blocks", () => {
    const doc = `text before

<!-- comment
{"id":"123"}
-->

## Heading`;

    const comments = [{ sourceOffset: 13, sourceLength: 29 }];
    const ranges = calculateHideRanges(doc, comments);

    expect(ranges).toHaveLength(1);
    expect(ranges[0].from).toBe(11); // Consumes leading newlines (positions 11-12)
    expect(ranges[0].to).toBe(42);   // Does NOT consume trailing newlines
    
    // Verify the character after 'to' is a newline (preserved)
    expect(doc[ranges[0].to]).toBe("\n");
  });

  it("should consume leading newlines before comment", () => {
    const doc = `text\n\n<!-- comment\n{}\n-->more`;
    const comments = [{ sourceOffset: 6, sourceLength: 21 }];
    const ranges = calculateHideRanges(doc, comments);

    expect(ranges[0].from).toBe(4); // Starts at 'text' end, consuming both \n
    expect(ranges[0].to).toBe(27);
  });

  it("should handle comment at start of document", () => {
    const doc = `<!-- comment\n{}\n-->\ntext`;
    const comments = [{ sourceOffset: 0, sourceLength: 19 }];
    const ranges = calculateHideRanges(doc, comments);

    expect(ranges[0].from).toBe(0);
    expect(ranges[0].to).toBe(19);
    expect(doc[ranges[0].to]).toBe("\n"); // Trailing newline preserved
  });

  it("should handle comment at end of document", () => {
    const doc = `text\n\n<!-- comment\n{}\n-->`;
    const comments = [{ sourceOffset: 6, sourceLength: 19 }];
    const ranges = calculateHideRanges(doc, comments);

    expect(ranges[0].from).toBe(4);
    expect(ranges[0].to).toBe(25);
  });

  it("leaves a user-typed newline above the block visible", () => {
    // Pressing Enter at the end of a commented heading inserts a third newline.
    // A greedy walk re-hides it, so the keypress appears to do nothing.
    const doc = `## Heading\n\n\n<!-- comment\n{}\n-->`;
    const comments = [{ sourceOffset: 13, sourceLength: 19 }];
    const ranges = calculateHideRanges(doc, comments);

    expect(ranges[0].from).toBe(11);
    expect(doc.slice(0, ranges[0].from)).toBe("## Heading\n");
  });
});

describe("calculateDeleteAtBlockEdge", () => {
  const block = { from: 10, to: 40 };
  const docLength = 60;

  it("backspacing after a block removes the character above it, not the block", () => {
    expect(calculateDeleteAtBlockEdge(40, false, block, docLength)).toEqual({ from: 9, to: 10, anchor: 9 });
  });

  it("deleting forward before a block removes the character below it", () => {
    expect(calculateDeleteAtBlockEdge(10, true, block, docLength)).toEqual({ from: 40, to: 41, anchor: 10 });
  });

  it("only acts on the boundary the keypress is aimed at", () => {
    expect(calculateDeleteAtBlockEdge(10, false, block, docLength)).toBeNull();
    expect(calculateDeleteAtBlockEdge(40, true, block, docLength)).toBeNull();
    expect(calculateDeleteAtBlockEdge(25, false, block, docLength)).toBeNull();
  });

  it("removes nothing when the block is at the start of the document", () => {
    const action = calculateDeleteAtBlockEdge(30, false, { from: 0, to: 30 }, docLength);
    expect(action).toEqual({ from: 0, to: 0, anchor: 30 });
  });

  it("removes nothing when the block is at the end of the document", () => {
    const action = calculateDeleteAtBlockEdge(10, true, { from: 10, to: docLength }, docLength);
    expect(action).toEqual({ from: docLength, to: docLength, anchor: 10 });
  });
});

describe("commentBlockGuard", () => {
  const block = [
    "<!-- comment",
    JSON.stringify({ id: "c1", target: { exact: "alpha" }, content: "Keep me.", created: { timestamp: "2026-01-01T00:00:00Z" } }),
    "-->",
  ].join("\n");
  // Text typed after a block's closing marker shares the block's last line, so a line delete
  // from there reaches back across the block.
  const tail = " tail";

  type Range = { from: number; to: number };

  function editorWith(doc: string, ...ranges: Array<number | Range>): EditorState {
    return EditorState.create({
      doc,
      selection: EditorSelection.create(
        ranges.map((range) => (typeof range === "number" ? EditorSelection.cursor(range) : EditorSelection.range(range.from, range.to)))
      ),
      extensions: [commentHider, commentBlockGuard, EditorState.allowMultipleSelections.of(true)],
    });
  }

  function hiddenRanges(state: EditorState): Range[] {
    const ranges: Range[] = [];
    state.field(commentHider).between(0, state.doc.length, (from, to) => {
      ranges.push({ from, to });
    });
    return ranges;
  }

  function hiddenRange(state: EditorState): Range {
    const ranges = hiddenRanges(state);
    expect(ranges).toHaveLength(1);
    return ranges[0];
  }

  /**
   * The transaction that a word or line delete command dispatches when it aims each empty
   * selection at `by(head)`. A target inside a hidden block is widened to the block's far edge,
   * as the commands do for any atomic range. A non-empty selection is deleted as it is, and the
   * user event comes from the last empty selection, as in the commands.
   */
  function commandDelete(state: EditorState, by: (head: number) => number) {
    const hidden = state.field(commentHider);
    let userEvent = "delete.selection";
    const spec = state.changeByRange((range) => {
      if (!range.empty) return { changes: { from: range.from, to: range.to }, range: EditorSelection.cursor(range.from) };
      let towards = by(range.head);
      const forward = towards > range.head;
      userEvent = forward ? "delete.forward" : "delete.backward";
      hidden.between(towards, towards, (from, to) => {
        if (from < towards && to > towards) towards = forward ? to : from;
      });
      const from = Math.min(range.head, towards);
      const to = Math.max(range.head, towards);
      return { changes: { from, to }, range: EditorSelection.cursor(from, from < range.head ? -1 : 1) };
    });
    return state.update(spec, { scrollIntoView: true, userEvent });
  }

  type Case = {
    name: string;
    caret: (hidden: Range) => number;
    target: (hidden: Range, doc: string) => number;
    expected: string;
    anchor: (hidden: Range) => number;
  };

  const placements: Array<{ name: string; doc: string; cases: Case[] }> = [
    {
      name: "mid-document",
      doc: `alpha beta\n\n${block}${tail}\n\ngamma delta`,
      cases: [
        { name: "backward from the block's edge", caret: (r) => r.to, target: (r) => r.to - "-->".length, expected: `alpha beta\n\n${block}${tail}\n\ngamma delta`, anchor: (r) => r.from },
        { name: "backward from beyond the block", caret: (r) => r.to + tail.length, target: () => 0, expected: `\n\n${block}\n\ngamma delta`, anchor: () => 0 },
        { name: "forward from the block's edge", caret: (r) => r.from, target: (r) => r.from + 1, expected: `alpha beta\n\n${block}tail\n\ngamma delta`, anchor: (r) => r.from },
        { name: "forward from before the block", caret: () => "alpha ".length, target: (r) => r.to + tail.length, expected: `alpha \n\n${block}\n\ngamma delta`, anchor: () => "alpha ".length },
      ],
    },
    {
      name: "at the start of the document",
      doc: `${block}${tail}\n\nalpha beta`,
      cases: [
        { name: "backward from the block's edge", caret: (r) => r.to, target: (r) => r.to - "-->".length, expected: `${block}${tail}\n\nalpha beta`, anchor: () => 0 },
        { name: "backward from beyond the block", caret: (r) => r.to + tail.length, target: () => 0, expected: `${block}\n\nalpha beta`, anchor: () => 0 },
        { name: "forward from the block's edge", caret: () => 0, target: () => "<!--".length, expected: `${block}tail\n\nalpha beta`, anchor: () => 0 },
        { name: "forward across the block", caret: () => 0, target: (r) => r.to + tail.length, expected: `${block}\n\nalpha beta`, anchor: () => 0 },
      ],
    },
    {
      name: "at the end of the document",
      doc: `alpha beta\n\n${block}`,
      cases: [
        { name: "backward from the block's edge", caret: (r) => r.to, target: (r) => r.to - "-->".length, expected: `alpha beta\n\n${block}`, anchor: (r) => r.from },
        { name: "backward across the block", caret: (r) => r.to, target: () => 0, expected: `\n\n${block}`, anchor: () => 0 },
        { name: "forward from the block's edge", caret: (r) => r.from, target: (r) => r.from + 1, expected: `alpha beta\n\n${block}`, anchor: (r) => r.from },
        { name: "forward from before the block", caret: () => "alpha ".length, target: (_r, doc) => doc.length, expected: `alpha \n\n${block}`, anchor: () => "alpha ".length },
      ],
    },
  ];

  describe.each(placements)("with the block $name", ({ doc, cases }) => {
    it.each(cases)("keeps the block on a delete $name", ({ caret, target, expected, anchor }) => {
      const state = editorWith(doc, 0);
      const range = hiddenRange(state);
      const tr = commandDelete(editorWith(doc, caret(range)), () => target(range, doc));

      expect(tr.newDoc.toString()).toBe(expected);
      expect(tr.newSelection.main.anchor).toBe(anchor(range));
    });
  });

  it("protects the block from every cursor of a multi-cursor delete", () => {
    const doc = `alpha beta\n\n${block}${tail}\n\ngamma delta`;
    const range = hiddenRange(editorWith(doc, 0));
    const state = editorWith(doc, range.to, doc.length);

    const tr = commandDelete(state, (head) => (head === range.to ? range.to - "-->".length : head - "delta".length));

    expect(tr.newDoc.toString()).toBe(`alpha beta\n\n${block}${tail}\n\ngamma `);
    expect(tr.newSelection.ranges.map((r) => r.head)).toEqual([range.from, doc.length - "delta".length]);
  });

  it("removes the character beyond the block from a near-edge cursor while another cursor deletes", () => {
    const doc = `alpha beta\n\n${block}${tail}\n\ngamma delta`;
    const range = hiddenRange(editorWith(doc, 0));
    const state = editorWith(doc, range.from, doc.length - "delta".length);

    const tr = commandDelete(state, (head) => head + 1);

    expect(tr.newDoc.toString()).toBe(`alpha beta\n\n${block}tail\n\ngamma elta`);
    expect(tr.newSelection.ranges.map((r) => r.head)).toEqual([range.from, doc.length - "delta".length - 1]);
  });

  it("keeps the block when another cursor has a selection", () => {
    const doc = `alpha beta\n\n${block}${tail}\n\ngamma delta`;
    const range = hiddenRange(editorWith(doc, 0));
    const state = editorWith(doc, { from: 0, to: "alpha".length }, range.to);

    const tr = commandDelete(state, () => range.to - "-->".length);

    expect(tr.newDoc.toString()).toBe(` beta\n\n${block}${tail}\n\ngamma delta`);
  });

  it("still deletes a selected block while another cursor deletes elsewhere", () => {
    const doc = `alpha beta\n\n${block}${tail}\n\ngamma delta`;
    const range = hiddenRange(editorWith(doc, 0));
    const state = editorWith(doc, { from: "alpha ".length, to: range.to }, doc.length);

    const tr = commandDelete(state, (head) => head - "delta".length);

    expect(tr.newDoc.toString()).toBe(`alpha ${tail}\n\ngamma `);
  });

  it("reports a block that two changes reach once", () => {
    // A cut from a caret on each edge takes both carets' lines, and both reach the block.
    const doc = `alpha beta\n\n${block}\n\ngamma`;
    const range = hiddenRange(editorWith(doc, 0));
    const state = editorWith(doc, range.from, range.to);
    const lastLine = state.doc.lineAt(range.to);
    const tr = state.update({
      changes: [{ from: 0, to: range.from + 1 }, { from: lastLine.from, to: lastLine.to + 1 }],
      userEvent: "delete.cut",
      filter: false,
    });

    const results = state.facet(EditorState.changeFilter).map((filter) => filter(tr));

    expect(results).toEqual([[range.from, range.to]]);
  });

  describe("with one block directly after another", () => {
    // Two comments on one paragraph are written one after the other, so the character beyond
    // the first hidden block is the first hidden newline of the second.
    const paragraph = "alpha beta";
    const comment = (id: string): CommentData => ({ id, target: { exact: "alpha" }, content: "Keep me.", created: { timestamp: "2026-01-01T00:00:00Z" } });
    const doc = addComment(addComment(`${paragraph}\n\ngamma`, comment("c1"), paragraph.length), comment("c2"), paragraph.length);

    it("removes nothing on a forward delete from the first block's near edge", () => {
      const state = editorWith(doc, paragraph.length);
      const [first, second] = hiddenRanges(state);
      expect(first).toEqual({ from: paragraph.length, to: second.from });

      const tr = commandDelete(state, (head) => head + 1);

      expect(tr.newDoc.toString()).toBe(doc);
      expect(tr.newSelection.main.head).toBe(paragraph.length);
    });

    it("removes the character beyond the second block on a forward delete from its near edge", () => {
      const [, second] = hiddenRanges(editorWith(doc, 0));

      const tr = commandDelete(editorWith(doc, second.from), (head) => head + 1);

      expect(tr.newDoc.toString()).toBe(doc.slice(0, second.to) + doc.slice(second.to + 1));
      expect(parseComments(tr.newDoc.toString())).toHaveLength(2);
    });
  });

  it("leaves a delete aimed away from the block alone", () => {
    const doc = `alpha beta\n\n${block}`;
    const range = hiddenRange(editorWith(doc, 0));

    const tr = commandDelete(editorWith(doc, range.from), () => "alpha ".length);

    expect(tr.newDoc.toString()).toBe(`alpha \n\n${block}`);
    expect(tr.newSelection.main.anchor).toBe("alpha ".length);
  });

  it("keeps the block when a cut takes the line the caret is on", () => {
    // A cut from an empty selection removes every line that holds a caret, and the caret at a
    // block's far edge is on the block's last line.
    const doc = `alpha beta\n\n${block}\n\ngamma`;
    const range = hiddenRange(editorWith(doc, 0));
    const state = editorWith(doc, range.to);
    const line = state.doc.lineAt(range.to);

    const tr = state.update({ changes: { from: line.from, to: line.to + 1 }, scrollIntoView: true, userEvent: "delete.cut" });

    expect(tr.newDoc.toString()).toBe(`alpha beta\n\n${block}\ngamma`);
  });

  it("leaves an edit that is not a delete alone", () => {
    const doc = `alpha beta\n\n${block}\n\ngamma`;
    const range = hiddenRange(editorWith(doc, 0));
    const state = editorWith(doc, range.to);

    const tr = state.update({ changes: { from: "alpha ".length, to: range.to, insert: "x" }, userEvent: "input.paste" });

    expect(tr.newDoc.toString()).toBe("alpha x\n\ngamma");
  });

  it("does not trim a delete of a non-empty selection", () => {
    const doc = `alpha beta\n\n${block}\n\ngamma`;
    const range = hiddenRange(editorWith(doc, 0));
    const state = EditorState.create({
      doc,
      selection: EditorSelection.single("alpha ".length, range.to),
      extensions: [commentHider, commentBlockGuard],
    });

    const tr = state.update(state.replaceSelection(""), { userEvent: "delete.selection" });

    expect(tr.newDoc.toString()).toBe("alpha \n\ngamma");
  });

  it("lets the popover and sidebar delete a comment", () => {
    // applyMarkdown writes through Editor.setValue, which replaces the whole document in one
    // change and carries no user event.
    const doc = `alpha beta\n\n${block}\n\ngamma`;
    const state = editorWith(doc, doc.length);
    const newMd = deleteComment(doc, "c1");

    const tr = state.update({ changes: { from: 0, to: state.doc.length, insert: newMd }, selection: EditorSelection.cursor(0) });

    expect(tr.newDoc.toString()).toBe(newMd);
    expect(parseComments(tr.newDoc.toString())).toHaveLength(0);
  });

  /** The transaction that transposeChars (Ctrl+T) dispatches for the caret. */
  function transpose(state: EditorState): Transaction {
    const pos = state.selection.main.head;
    const line = state.doc.lineAt(pos);
    const from = pos === line.from ? pos - 1 : findClusterBreak(line.text, pos - line.from, false) + line.from;
    const to = pos === line.to ? pos + 1 : findClusterBreak(line.text, pos - line.from, true) + line.from;
    return state.update({
      changes: { from, to, insert: state.doc.slice(pos, to).append(state.doc.slice(from, pos)) },
      selection: EditorSelection.cursor(to),
      scrollIntoView: true,
      userEvent: "move.character",
    });
  }

  /** The transaction that a line swap up or down dispatches for the caret's line. */
  function swapLine(state: EditorState, forward: boolean): Transaction {
    const head = state.selection.main.head;
    const line = state.doc.lineAt(head);
    const next = state.doc.lineAt(forward ? line.to + 1 : line.from - 1);
    const changes = forward
      ? [{ from: line.to, to: next.to }, { from: line.from, insert: next.text + state.lineBreak }]
      : [{ from: next.from, to: line.from }, { from: line.to, insert: state.lineBreak + next.text }];
    const size = next.length + 1;
    return state.update({
      changes,
      selection: EditorSelection.cursor(forward ? head + size : head - size),
      scrollIntoView: true,
      userEvent: "move.line",
    });
  }

  /** The transaction that deleteLine, which Obsidian's Delete paragraph runs, dispatches for the caret. */
  function deleteLine(state: EditorState): Transaction {
    let { from, to } = state.doc.lineAt(state.selection.main.head);
    if (from > 0) from--;
    else if (to < state.doc.length) to++;
    return state.update({ changes: { from, to }, scrollIntoView: true, userEvent: "delete.line" });
  }

  describe("on moves and line deletes", () => {
    const doc = `alpha beta\n\n${block}${tail}\n\ngamma delta`;
    const cases: Array<{ name: string; caret: (hidden: Range) => number; edit: (state: EditorState) => Transaction; expected: string }> = [
      { name: "keeps the block on a transpose at its far edge", caret: (r) => r.to, edit: transpose, expected: doc },
      { name: "keeps the block on a transpose at its near edge", caret: (r) => r.from, edit: transpose, expected: doc },
      { name: "keeps the block on a line swap up from its last line", caret: (r) => r.to, edit: (s) => swapLine(s, false), expected: doc },
      { name: "keeps the block on a line swap down from its last line", caret: (r) => r.to, edit: (s) => swapLine(s, true), expected: doc },
      { name: "transposes the characters before the block's near edge", caret: (r) => r.from - 1, edit: transpose, expected: `alpha beat\n\n${block}${tail}\n\ngamma delta` },
      { name: "swaps lines that do not reach the block", caret: () => doc.length, edit: (s) => swapLine(s, false), expected: `alpha beta\n\n${block}${tail}\ngamma delta\n` },
      { name: "removes only the text beyond the block on a line delete from its last line", caret: (r) => r.to + tail.length, edit: deleteLine, expected: `alpha beta\n\n${block}\n\ngamma delta` },
      { name: "deletes a line that does not reach the block", caret: () => doc.length, edit: deleteLine, expected: `alpha beta\n\n${block}${tail}\n` },
    ];

    it.each(cases)("$name", ({ caret, edit, expected }) => {
      const at = caret(hiddenRange(editorWith(doc, 0)));
      const tr = edit(editorWith(doc, at));

      expect(tr.newDoc.toString()).toBe(expected);
      if (expected === doc) expect(tr.newSelection.main.head).toBe(at);
    });

    it("keeps the block on a line delete from its closing line", () => {
      const closing = `alpha beta\n\n${block}\n\ngamma`;
      const range = hiddenRange(editorWith(closing, 0));

      const tr = deleteLine(editorWith(closing, range.to));

      expect(tr.newDoc.toString()).toBe(closing);
    });
  });
});
