/**
 * @jest-environment jsdom
 */

// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { highlightClasses } from "../src/editor-extension";

const SLUG_ALPHABET = /^[a-z0-9-]+$/;

// markTableCells passes these classes to classList.add, and the highlight decoration joins
// them into one class attribute, so both uses are exercised here.
function addToCell(type: string, status: string): HTMLTableCellElement {
  const cell = document.createElement("td");
  cell.classList.add(...highlightClasses(type, status));
  return cell;
}

describe("highlightClasses", () => {
  it("keeps the class names of ordinary values", () => {
    expect(highlightClasses("question", "resolved")).toEqual(["mc-highlight", "mc-type-question", "mc-status-resolved"]);
    expect(highlightClasses("comment", "open")).toEqual(["mc-highlight", "mc-type-comment", "mc-status-open"]);
  });

  it("documents why the slug is needed: a raw value with a space throws", () => {
    expect(() => document.createElement("td").classList.add("mc-type-needs review")).toThrow();
  });

  it("does not throw or leave the slug alphabet for a type containing a space", () => {
    let cell: HTMLTableCellElement | undefined;
    expect(() => { cell = addToCell("needs review", "open"); }).not.toThrow();
    expect(Array.from(cell!.classList)).toEqual(["mc-highlight", "mc-type-needsreview", "mc-status-open"]);
    for (const name of Array.from(cell!.classList)) expect(name).toMatch(SLUG_ALPHABET);
  });

  it("does not throw or leave the slug alphabet for a type containing markup", () => {
    let cell: HTMLTableCellElement | undefined;
    expect(() => { cell = addToCell('"><img src=x onerror="alert(1)">', "open"); }).not.toThrow();
    for (const name of Array.from(cell!.classList)) expect(name).toMatch(SLUG_ALPHABET);
    expect(cell!.getAttributeNames()).toEqual(["class"]);
  });

  it("cannot add classes of its own through the decoration's class attribute", () => {
    const span = document.createElement("span");
    span.className = highlightClasses("question mc-popover", 'open" data-x="1').join(" ");
    expect(Array.from(span.classList)).toEqual(["mc-highlight", "mc-type-questionmc-popover", "mc-status-opendata-x1"]);
    for (const name of Array.from(span.classList)) expect(name).toMatch(SLUG_ALPHABET);
  });

  it("omits a modifier whose value reduces to nothing", () => {
    expect(highlightClasses("!!!", "open")).toEqual(["mc-highlight", "mc-status-open"]);
  });
});
