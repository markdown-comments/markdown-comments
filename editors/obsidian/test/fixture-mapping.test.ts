// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Pins the source-side half of table cell marking against test/fixtures/table-cases.md.
 *
 * markTableCells maps a comment's resolved offset to one rendered cell in three steps: find the
 * table's source range, find which source row the offset falls in, then count unescaped pipes to
 * get the column. Only the last step is imported here. The first two need a live EditorView, so
 * they are MIRRORED below rather than exercised.
 *
 * That mirror is a known limit, not an oversight. Mutating columnAt does fail these tests, but
 * mutating markTableCells' own row mapping does not: an off-by-one on the header row leaves all 17
 * green. The real mapping is guarded by test/fixtures/dom-check.js, which runs inside Obsidian and
 * caught exactly that mutation. Read "Checking the fixture still bites" in TESTING.md before
 * treating a green run here as proof the mapping is right.
 */
import * as fs from "fs";
import * as path from "path";
import { parseComments, resolveTargets } from "@markdown-comments/core";
import { columnAt, stripBlockquote } from "../src/editor-extension";

const FIXTURE = path.join(__dirname, "fixtures", "table-cases.md");

// Kept in step with markTableCells. If that regex changes, this has to change with it.
const TABLE_DELIMITER_ROW = /^[\s:|-]*-[\s:|-]*$/;

interface Block {
  from: number;
  to: number;
}

function lineOffsets(doc: string): number[] {
  const offsets: number[] = [];
  let at = 0;
  for (const line of doc.split("\n")) {
    offsets.push(at);
    at += line.length + 1;
  }
  return offsets;
}

/** markTableCells tests each row with its callout or blockquote prefix stripped. */
const isDelimiterRow = (row: string) => TABLE_DELIMITER_ROW.test(stripBlockquote(row).text);

/**
 * Stands in for lineBlockAt(posAtDOM(table)): the contiguous run of unindented lines holding a
 * delimiter row. A row counts if it contains a pipe anywhere, so section D's pipe-separated rows
 * with no leading pipe and section F's `>`-prefixed callout rows are matched too. Indented tables
 * are deliberately not matched, so a case Obsidian renders differently shows up as "no block"
 * rather than as a confidently wrong answer.
 */
function tableBlocks(doc: string): Block[] {
  const lines = doc.split("\n");
  const starts = lineOffsets(doc);
  const blocks: Block[] = [];

  let i = 0;
  while (i < lines.length) {
    const looksLikeRow = (l: string | undefined) => !!l && /\|/.test(l) && !/^\s/.test(l);
    if (!looksLikeRow(lines[i])) {
      i++;
      continue;
    }
    let j = i;
    while (looksLikeRow(lines[j + 1])) j++;
    if (lines.slice(i, j + 1).some(isDelimiterRow)) {
      blocks.push({ from: starts[i], to: starts[j] + lines[j].length });
    }
    i = j + 1;
  }

  return blocks;
}

/** Mirrors markTableCells' offset -> (rendered row, column) mapping. */
function cellFor(doc: string, offset: number): { row: number; column: number; source: string } | null {
  const block = tableBlocks(doc).find((b) => offset >= b.from && offset <= b.to);
  if (!block) return null;

  const rows = doc.slice(block.from, block.to).split("\n");
  const delimiterRow = rows.findIndex(isDelimiterRow);
  if (delimiterRow < 1) return null;

  let at = block.from;
  const sourceRows = rows.map((text, index) => {
    const row = { text, index, start: at };
    at += text.length + 1;
    return row;
  });

  const source = sourceRows.find((r) => offset >= r.start && offset <= r.start + r.text.length);
  if (!source) return null;

  // The delimiter row is not rendered: the row above it is the header, every row below shifts up.
  const row =
    source.index === delimiterRow - 1 ? 0 : source.index > delimiterRow ? source.index - delimiterRow : -1;
  if (row < 0) return null;

  return { row, column: columnAt(source.text, offset - source.start), source: source.text };
}

describe("columnAt", () => {
  it("ignores the leading pipe", () => {
    const row = "| a | b | c |";
    expect(columnAt(row, row.indexOf("a"))).toBe(0);
    expect(columnAt(row, row.indexOf("b"))).toBe(1);
    expect(columnAt(row, row.indexOf("c"))).toBe(2);
  });

  it("counts from zero when there is no leading pipe", () => {
    const row = "a | b | c";
    expect(columnAt(row, row.indexOf("a"))).toBe(0);
    expect(columnAt(row, row.indexOf("c"))).toBe(2);
  });

  it("does not treat an escaped pipe as a boundary", () => {
    const row = "| a \\| b | c |";
    expect(columnAt(row, row.indexOf("c"))).toBe(1);
  });
});

describe("fixture table cases", () => {
  const doc = fs.readFileSync(FIXTURE, "utf8");
  const comments = parseComments(doc);
  const targets = resolveTargets(comments, doc);

  // id -> [rendered row, column], or null where the mirror finds no table block. The reason
  // differs per case and is noted on the line.
  const EXPECTED: Record<string, [number, number] | null> = {
    t2: [2, 2], // table B, Open support tickets row, Status
    t3: [0, 1], // table B, Owner header
    t4: [1, 2], // table C, Response time row, Status
    t5: [1, 2], // table D, Queue depth row, Notes
    t6: [2, 2], // table D, Pipe in cell row, Notes
    t7: [1, 1], // table E, Effect
    t10: [1, 1], // table H, Center
    t11: [1, 2], // table H, Right
    t8: [1, 1], // table F, inside a callout, State
    t9: null, // Obsidian renders no table at all for an indented one; an inline highlight handles it
    t12: null, // section I, inline text
    t13: [1, 1], // table I, filter row, Value
    t14: null, // section J, inline text, archived
  };

  it("anchors every comment in the fixture", () => {
    for (const comment of comments) {
      expect(targets.get(comment.data.id)).toBeDefined();
    }
  });

  // The cross-table cases exist to prove a comment marks one cell rather than every cell holding the
  // same text, and they depend entirely on prefix/suffix. resolveTargets falls back to
  // "first-occurrence" when those stop matching, which for t2 and t3 is still the intended cell, so
  // without this the fixture's whole point can break while staying green.
  it.each(["t2", "t3", "t4"])("disambiguates %s by prefix or suffix", (id) => {
    expect(targets.get(id)!.confidence).toBe("disambiguated");
  });

  it.each(Object.entries(EXPECTED))("maps %s", (id, expected) => {
    const target = targets.get(id);
    expect(target).toBeDefined();

    const got = cellFor(doc, target!.sourceOffset);
    if (expected === null) {
      expect(got).toBeNull();
      return;
    }
    expect(got).not.toBeNull();
    expect([got!.row, got!.column]).toEqual(expected);
  });
});
