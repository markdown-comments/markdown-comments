/**
 * @jest-environment jsdom
 */

// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { badge } from "../src/comment-popover";

jest.mock("@markdown-comments/core", () => ({
  parseComments: jest.fn(() => []),
  addComment: jest.fn((md: string) => md),
  updateComment: jest.fn((md: string) => md),
  deleteComment: jest.fn((md: string) => md),
  addReply: jest.fn((md: string) => md),
}));

describe("badge", () => {
  it("renders the label as text and derives a modifier class from the slug", () => {
    const el = badge("mc-type-badge", "mc-type", "suggestion", "💬 suggestion");
    expect(el.className).toBe("mc-type-badge mc-type-suggestion");
    expect(el.classList.contains("mc-type-badge-suggestion")).toBe(false);
    expect(el.textContent).toBe("💬 suggestion");
  });

  it("omits the modifier class when the slug reduces to nothing", () => {
    expect(badge("mc-status-badge", "mc-status", "!!!", "x").className).toBe("mc-status-badge");
  });

  // The type and status fields come from the comment payload in a markdown document,
  // which may have come from an untrusted source. They previously reached innerHTML
  // unescaped, so these cases pin the fix.
  it("does not execute markup supplied as a label", () => {
    const el = badge("mc-type-badge", "mc-type", "comment", '<img src=x onerror="alert(1)">');
    expect(el.querySelector("img")).toBeNull();
    expect(el.children.length).toBe(0);
    expect(el.textContent).toBe('<img src=x onerror="alert(1)">');
  });

  it("cannot break out of the class attribute via the slug", () => {
    const el = badge("mc-type-badge", "mc-type", '"><script>alert(1)</script>', "x");
    expect(el.className).not.toContain("<");
    expect(el.className).not.toContain('"');
    expect(el.className).toBe("mc-type-badge mc-type-scriptalert1script");
    expect(el.getAttributeNames()).toEqual(["class"]);
  });

  it("cannot add extra classes via whitespace in the slug", () => {
    const el = badge("mc-type-badge", "mc-type", "suggestion mc-popover\tx", "x");
    expect(Array.from(el.classList)).toEqual(["mc-type-badge", "mc-type-suggestionmc-popoverx"]);
  });

  it("strips markup from a crafted status while keeping the value visible as text", () => {
    const el = badge("mc-status-badge", "mc-status", "<b>open</b>", "<b>open</b>");
    expect(el.querySelector("b")).toBeNull();
    expect(el.textContent).toBe("<b>open</b>");
    expect(el.className).toBe("mc-status-badge mc-status-bopenb");
  });

  it("lowercases the slug so class names stay predictable", () => {
    expect(badge("mc-type-badge", "mc-type", "SUGGESTION", "s").className).toBe("mc-type-badge mc-type-suggestion");
  });
});
