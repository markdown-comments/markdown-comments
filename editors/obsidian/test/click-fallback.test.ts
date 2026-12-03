/**
 * @jest-environment jsdom
 */

// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { EditorState } from "@codemirror/state";
import { CommentStore } from "@markdown-comments/core";
import { commentIdsAtClick, type ClickedEditor } from "../src/editor-extension";

function block(id: string, exact: string, status?: string): string {
  const data = {
    id,
    target: { exact },
    content: `Comment ${id}.`,
    ...(status ? { status } : {}),
    created: { timestamp: "2026-01-01T00:00:00Z" },
  };
  return ["<!-- comment", JSON.stringify(data), "-->"].join("\n");
}

const doc = [
  "The open phrase, the resolved phrase, the archived phrase and the shared phrase sit here.",
  "",
  block("open", "open phrase"),
  "",
  block("resolved", "resolved phrase", "resolved"),
  "",
  block("archived", "archived phrase", "archived"),
  "",
  block("shared-open", "shared phrase"),
  "",
  block("shared-resolved", "shared phrase", "resolved"),
].join("\n");

const state = EditorState.create({ doc });
const store = new CommentStore();

const SHOW_ALL = { showResolved: true, showArchived: true };
const HIDE_RESOLVED = { showResolved: false, showArchived: true };
const HIDE_ARCHIVED = { showResolved: true, showArchived: false };

/** The first offset of `text`, which the line above the comment blocks holds. */
const at = (text: string) => doc.indexOf(text);

/** Dispatch a real click on an element and return what the fallback picks for it. */
function click(
  pos: number | null,
  settings: { showResolved: boolean; showArchived: boolean },
  { inEditor = true } = {}
): { ids: string[]; posAtCoords: jest.Mock } {
  const dom = document.createElement("div");
  const line = dom.appendChild(document.createElement("div"));
  const outside = document.createElement("div");
  document.body.replaceChildren(dom, outside);

  const posAtCoords = jest.fn(() => pos);
  const view: ClickedEditor = { dom, state, posAtCoords };
  let ids: string[] = [];
  document.addEventListener(
    "click",
    (e) => { ids = commentIdsAtClick(view, e, settings.showResolved, settings.showArchived, store); },
    { once: true }
  );
  (inEditor ? line : outside).dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 12, clientY: 34 }));
  return { ids, posAtCoords };
}

describe("commentIdsAtClick", () => {
  it("opens an open comment under the click", () => {
    expect(click(at("open phrase"), { showResolved: false, showArchived: false }).ids).toEqual(["open"]);
  });

  it("skips a resolved comment while Show resolved is off", () => {
    expect(click(at("resolved phrase"), HIDE_RESOLVED).ids).toEqual([]);
  });

  it("opens a resolved comment while Show resolved is on", () => {
    expect(click(at("resolved phrase"), SHOW_ALL).ids).toEqual(["resolved"]);
  });

  it("skips an archived comment while Show archived is off", () => {
    expect(click(at("archived phrase"), HIDE_ARCHIVED).ids).toEqual([]);
  });

  it("opens an archived comment while Show archived is on", () => {
    expect(click(at("archived phrase"), SHOW_ALL).ids).toEqual(["archived"]);
  });

  it("keeps a shown comment that overlaps a hidden one", () => {
    expect(click(at("shared phrase"), HIDE_RESOLVED).ids).toEqual(["shared-open"]);
    expect(click(at("shared phrase"), SHOW_ALL).ids).toEqual(["shared-open", "shared-resolved"]);
  });

  it("covers the target's last character and nothing past it", () => {
    const end = at("open phrase") + "open phrase".length;
    expect(click(end - 1, SHOW_ALL).ids).toEqual(["open"]);
    expect(click(end, SHOW_ALL).ids).toEqual([]);
  });

  it("maps the click's own coordinates", () => {
    const { posAtCoords } = click(at("open phrase"), SHOW_ALL);
    expect(posAtCoords).toHaveBeenCalledWith({ x: 12, y: 34 });
  });

  it("ignores a click outside the editor", () => {
    const { ids, posAtCoords } = click(at("open phrase"), SHOW_ALL, { inEditor: false });
    expect(ids).toEqual([]);
    expect(posAtCoords).not.toHaveBeenCalled();
  });

  it("ignores a click with no document position", () => {
    expect(click(null, SHOW_ALL).ids).toEqual([]);
  });
});
