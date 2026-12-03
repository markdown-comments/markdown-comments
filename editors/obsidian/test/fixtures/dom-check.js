// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

/*
 * Asserts the rendered DOM for test/fixtures/table-cases.md, and what a click on a comment's
 * target opens.
 *
 * Runs inside Obsidian's renderer, where the plugin's decorations actually exist. Unit tests
 * cannot reach this: jest resolves @codemirror/view to the dev tree, while at runtime esbuild
 * marks it external and Obsidian supplies its own copy.
 *
 *   pnpm e2e                          # unattended, see test/e2e/run.mjs
 *   obsidian vault="<vault>" open path="table-cases.md"
 *   obsidian vault="<vault>" eval code=...     # see TESTING.md, Running the check
 *
 * CM6 only renders the viewport, so a case whose cell has scrolled out of the DOM is reported
 * as inconclusive rather than failed. Scroll to each section, or drive it from a loop.
 */
(() => {
  // id: [expected cell text, expected type, where the highlight should land]
  const EXPECT = {
    t1: ["anchored phrase for the baseline highlight check", "comment", "inline"],
    t2: ["At risk", "issue", "cell"],
    t3: ["Owner", "question", "cell"],
    t4: ["At risk", "praise", "cell"],
    t5: ["spillover path", "comment", "cell"],
    t6: ["escaped delimiter", "suggestion", "cell"],
    t7: ["counts matches", "issue", "cell"],
    t8: ["callout-green", "comment", "cell"],
    t9: ["list-green", "comment", "inline"],
    t10: ["bbb", "comment", "cell"],
    t11: ["ccc", "issue", "cell"],
    // An unlisted type and status read as "comment" and "open", so these match t1.
    t12: ["inline target with a made-up type and status", "comment", "inline"],
    t13: ["crafted-values", "comment", "cell"],
  };

  // Cases that fail for a reason already understood and accepted. Keeping them here means a
  // NEW failure is visible in FAILURES rather than lost among the expected ones.
  const KNOWN_GAPS = {};

  // Resolved comments are only decorated when the Show resolved setting is on.
  const KNOWN_RESOLVED = new Set(["t11"]);

  // Find the leaf by the file it holds, not via document or the active leaf. A popout window has
  // its own document, so `document.querySelector` cannot see a fixture open in another window, and
  // `.mod-active` may point at a leaf in a window this script is not measuring. Going through the
  // leaf gives the right containerEl whichever window it lives in.
  const FIXTURE = "table-cases.md";
  const leaves = app.workspace
    .getLeavesOfType("markdown")
    .filter((l) => l.view && l.view.file && l.view.file.path === FIXTURE);
  const leaf = leaves[0];

  if (!leaf) {
    return JSON.stringify({
      error: "fixture is not open in any window - nothing was measured",
      openMarkdownFiles: app.workspace
        .getLeavesOfType("markdown")
        .map((l) => (l.view && l.view.file ? l.view.file.path : "(none)")),
      hint: "copy test/fixtures/table-cases.md into the vault, wait for it to appear in the file list, then run `obsidian open path=table-cases.md`",
    });
  }

  const cm = leaf.view.containerEl.querySelector(".cm-editor");
  if (!cm) {
    return JSON.stringify({
      error: "fixture is open but not in an editor - switch out of Reading view",
      note: leaf.view.file.path,
    });
  }

  // Styles must be resolved in the window that owns the element, or a popout returns nothing.
  const win = cm.ownerDocument.defaultView || window;
  const tintOf = (el) => win.getComputedStyle(el).backgroundColor;

  const isCell = (el) => /^(TD|TH)$/.test(el.tagName);
  const idsOf = (el) => (el.getAttribute("data-comment-ids") || "").split(",").filter(Boolean);
  const marked = [...cm.querySelectorAll("[data-comment-ids]")];
  const rendered = cm.textContent || "";

  // Status beats type in the stylesheet today, so every open comment shares one tint. Compare
  // a cell against inline text of the same status rather than against its own type colour.
  const inlineRef = marked.find((el) => idsOf(el).includes("t1")) || marked.find((el) => !isCell(el));
  const inlineTint = inlineRef ? tintOf(inlineRef) : "";

  const rows = Object.entries(EXPECT).map(([id, [text, type, where]]) => {
    const el = marked.find((e) => idsOf(e).includes(id));
    const tint = el ? tintOf(el) : "";
    const opaque = !!tint && tint !== "rgba(0, 0, 0, 0)" && tint !== "transparent";
    return {
      id,
      want: where,
      found: !!el,
      tag: el ? el.tagName : "",
      placeOk: el ? (where === "cell" ? isCell(el) : !isCell(el)) : false,
      textOk: el ? el.textContent.trim() === text : false,
      got: el ? el.textContent.trim().slice(0, 30) : "",
      typeOk: el ? el.classList.contains("mc-type-" + type) : false,
      tint,
      tinted: opaque,
      matchesInline: tint === inlineTint,
      // A marked element proves the case is rendered even when the text match does not, e.g. the
      // mark landed on the wrong cell. Without the `!!el` arm such a case counts as neither a
      // failure nor inconclusive, and disappears.
      onScreen: !!el || rendered.includes(text),
      knownGap: KNOWN_GAPS[id] || "",
    };
  });

  // t11 is the only resolved case, and a resolved comment is undecorated when the setting is off.
  // Failing it then would report a settings state as a plugin defect.
  const showResolved = app.plugins.plugins["markdown-comments"]?.settings?.showResolved !== false;
  // t14 is archived, so it is hidden only while Show archived is off, which is the default.
  const showArchived = app.plugins.plugins["markdown-comments"]?.settings?.showArchived === true;
  const skipped = (r) => KNOWN_RESOLVED.has(r.id) && !showResolved;

  const broken = (r) => !r.found || !r.placeOk || !r.textOk || !r.typeOk || !r.tinted;

  // Per-case rows cannot express the gutter, because widgetMarker collapses every comment in one
  // table into a single marker, so there is no comment-to-marker mapping to assert. These whole-
  // document checks cover it instead. Without them, deleting the widgetMarker hook leaves FAILURES
  // empty and the layer table's claim to cover the gutter is false.
  const live = rows.filter((r) => r.onScreen && !skipped(r));
  const anyMarked = live.some((r) => r.found);
  const checks = [
    {
      name: "gutterColumnRendered",
      ok: !anyMarked || !!cm.querySelector(".mc-comment-gutter"),
      detail: "a document with visible comments must render the comment gutter",
    },
    {
      name: "gutterMarkersPresent",
      ok: !anyMarked || cm.querySelectorAll(".mc-comment-gutter-marker").length > 0,
      detail: "a document with visible comments must render at least one gutter marker",
    },
    {
      name: "cellTintsMatchInline",
      ok: live
        .filter((r) => r.found && !KNOWN_RESOLVED.has(r.id))
        .every((r) => r.matchesInline),
      detail: "an open comment on a cell must resolve to the same tint as inline text",
    },
    {
      name: "archivedUnmarked",
      ok: showArchived || !marked.some((el) => idsOf(el).includes("t14")),
      detail: "an archived comment must get no highlight while Show archived is off",
    },
  ];

  // Clicks dispatched on the element under a comment's target, at the same coordinates. A hidden
  // comment must open no popover and an open comment must open its own. Hidden cases run first,
  // because an open case leaves the popover showing. A case passes or fails on whether the
  // popover shows that comment's content, so a popover left open by an earlier run cannot make it
  // pass. t2's cell carries the highlight class, so its click takes the highlight path. t1 is
  // clicked on its line rather than on its highlight, so only the fallback can open it.
  // id: [target text, or null to click the comment's marked cell, content snippet, should open]
  const CLICKS = {
    t14: ["archived target that a click must leave closed", "Archived comment on inline text.", false],
    t1: ["anchored phrase for the baseline highlight check", "Baseline. Inline highlight", true],
    t2: [null, "Body cell in table B.", true],
  };
  const view = leaf.view.editor && leaf.view.editor.cm;
  const doc = cm.ownerDocument;
  const pointAt = (id, text) => {
    if (text) {
      const at = view ? view.state.doc.toString().indexOf(text) : -1;
      const box = at >= 0 ? view.coordsAtPos(at + Math.floor(text.length / 2)) : null;
      return box && { x: box.left + 1, y: (box.top + box.bottom) / 2 };
    }
    const cell = marked.find((e) => idsOf(e).includes(id));
    const r = cell && cell.getBoundingClientRect();
    return r && { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  const clicks = Object.entries(CLICKS)
    .filter(([id]) => !(id === "t14" && showArchived))
    .map(([id, [text, snippet, shouldOpen]]) => {
      const p = pointAt(id, text);
      // The topmost element inside the editor, because Obsidian's vault trust prompt can sit
      // over the note when the check runs.
      const hit = p && doc.elementsFromPoint(p.x, p.y).find((e) => cm.contains(e));
      const el = hit && id === "t1" ? hit.closest(".cm-line") : hit;
      if (!el) return { id, shouldOpen, onScreen: false };
      el.dispatchEvent(new win.MouseEvent("click", { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y }));
      const pop = doc.querySelector(".mc-popover");
      const opened = !!pop && pop.style.display !== "none" && pop.textContent.includes(snippet);
      return { id, shouldOpen, onScreen: true, clicked: [el.tagName, ...el.classList].join("."), opened };
    });
  // A mousedown outside the popover closes it, as a user's next click would.
  doc.body.dispatchEvent(new win.MouseEvent("mousedown", { bubbles: true }));

  return JSON.stringify(
    {
      note: leaf.view.file.path,
      window: win === window ? "main" : "popout",
      plugin: app.plugins.plugins["markdown-comments"]?.manifest?.version,
      showResolved: app.plugins.plugins["markdown-comments"]?.settings?.showResolved,
      showArchived: app.plugins.plugins["markdown-comments"]?.settings?.showArchived,
      tablesRendered: cm.querySelectorAll("table").length,
      gutterPresent: !!cm.querySelector(".mc-comment-gutter"),
      gutterMarkers: cm.querySelectorAll(".mc-comment-gutter-marker").length,
      cellsMarked: marked.filter(isCell).length,
      inlineMarked: marked.filter((el) => !isCell(el)).length,
      FAILURES: rows
        .filter((r) => r.onScreen && !skipped(r) && broken(r) && !r.knownGap)
        .map((r) => r.id)
        .concat(checks.filter((c) => !c.ok).map((c) => "check:" + c.name))
        .concat(clicks.filter((c) => c.onScreen && c.opened !== c.shouldOpen).map((c) => "click:" + c.id)),
      INCONCLUSIVE_offScreen: rows
        .filter((r) => !r.onScreen)
        .map((r) => r.id)
        .concat(clicks.filter((c) => !c.onScreen).map((c) => "click:" + c.id)),
      SKIPPED_needsShowResolved: rows.filter(skipped).map((r) => r.id),
      checks,
      clicks,
      // Gated on onScreen for the same reason as FAILURES: a known gap that has merely scrolled
      // out is untinted too, and reporting it as still failing is the confound this separation
      // exists to avoid.
      knownGapsStillFailing: rows
        .filter((r) => r.knownGap && r.onScreen && !r.tinted)
        .map((r) => r.id),
      // A gap fixed upstream is otherwise invisible here: it drops out of
      // knownGapsStillFailing and is excluded from FAILURES, so the run reads as "nothing to
      // do". Naming it is the signal to delete the KNOWN_GAPS entry and update EXPECTED in
      // fixture-mapping.test.ts, which will still be asserting the old behaviour.
      knownGapsNowPassing: rows
        .filter((r) => r.knownGap && r.onScreen && !broken(r))
        .map((r) => r.id),
      tintDiffersFromInline: rows
        .filter((r) => r.found && !KNOWN_RESOLVED.has(r.id) && !r.matchesInline)
        .map((r) => r.id + "=" + r.tint),
      rows,
    },
    null,
    1
  );
})();
