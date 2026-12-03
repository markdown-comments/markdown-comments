/**
 * @jest-environment jsdom
 */

// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { CommentPopover } from "../src/comment-popover";

// The core parser is deliberately left unmocked. It does not validate `type` or `status`
// against the values the specification lists, so a document can carry any string in
// either field, and only a real parse of a markdown payload delivers such a value to the
// popover the way a crafted document would.
function documentWithComment(fields: Record<string, unknown>): string {
  const data = {
    id: "c1",
    target: { exact: "word" },
    content: "body",
    created: { timestamp: "2026-01-01T00:00:00Z", author: "someone" },
    ...fields,
  };
  return `Some word here.\n\n<!-- comment ${JSON.stringify(data)} -->\n`;
}

let popover: CommentPopover | null = null;

function renderPopover(fields: Record<string, unknown>): HTMLElement {
  const markdown = documentWithComment(fields);
  popover = new CommentPopover(jest.fn(), () => markdown, () => "");
  popover.showForComments(["c1"], new MouseEvent("click", { clientX: 10, clientY: 10 }));
  const el = document.querySelector<HTMLElement>(".mc-popover");
  if (!el) throw new Error("popover element was not attached to the document");
  return el;
}

afterEach(() => {
  popover?.destroy();
  popover = null;
});

describe("CommentPopover header", () => {
  // The header once interpolated `type` and `status` into innerHTML, so a crafted value in
  // a document became live markup in the popover.
  it("renders a crafted type and status as text rather than markup", () => {
    const type = "<img src=x onerror=alert(1)>";
    const status = '"><img src=x onerror=alert(2)>';
    const el = renderPopover({ type, status });

    expect(el.querySelector("img")).toBeNull();

    // Neither value is one the specification lists, so the header shows the defaults.
    const typeBadge = el.querySelector(".mc-type-badge");
    expect(typeBadge).not.toBeNull();
    expect(typeBadge!.children.length).toBe(0);
    expect(typeBadge!.textContent).toBe("\u{1F4AC} comment");
    expect(typeBadge!.getAttributeNames()).toEqual(["class"]);
    expect(el.querySelector(".mc-status-badge")).toBeNull();
  });

  it("renders an unrecognized type as a comment and an unrecognized status as open", () => {
    const el = renderPopover({ type: "nonsense", status: "nonsense" });

    const typeBadge = el.querySelector(".mc-type-badge");
    expect(typeBadge).not.toBeNull();
    expect(Array.from(typeBadge!.classList)).toEqual(["mc-type-badge", "mc-type-comment"]);
    expect(typeBadge!.textContent).toBe("\u{1F4AC} comment");
    expect(el.querySelector(".mc-status-badge")).toBeNull();

    const actions = Array.from(el.querySelectorAll(".mc-actions button")).map(b => b.textContent);
    expect(actions).toContain("Resolve");
    expect(actions).not.toContain("Reopen");
  });

  // styles.css colours the type badge through `.mc-type-<type>`, so the modifier class
  // has to keep that exact name.
  it("gives a suggestion's type badge the class the stylesheet colours", () => {
    const typeBadge = renderPopover({ type: "suggestion" }).querySelector(".mc-type-badge");
    expect(typeBadge).not.toBeNull();
    expect(Array.from(typeBadge!.classList)).toEqual(["mc-type-badge", "mc-type-suggestion"]);
  });

  it("gives a resolved comment's status badge the class the stylesheet targets", () => {
    const statusBadge = renderPopover({ status: "resolved" }).querySelector(".mc-status-badge");
    expect(statusBadge).not.toBeNull();
    expect(Array.from(statusBadge!.classList)).toEqual(["mc-status-badge", "mc-status-resolved"]);
  });
});
