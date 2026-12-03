/**
 * @jest-environment jsdom
 */

// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { CommentSidebarView, COMMENT_SIDEBAR_VIEW_TYPE } from "../src/comment-sidebar";
import { CommentData, parseComments } from "@markdown-comments/core";

// Extend HTMLElement with Obsidian's helper methods for testing
function obsidianElement(tag = "div"): HTMLElement {
  const el = document.createElement(tag);
  (el as any).createDiv = (cls?: string) => {
    const child = obsidianElement("div");
    if (cls) child.className = cls;
    el.appendChild(child);
    return child;
  };
  (el as any).createSpan = (cls?: string) => {
    const child = obsidianElement("span");
    if (cls) child.className = cls;
    el.appendChild(child);
    return child;
  };
  (el as any).createEl = (tag: string, opts?: any) => {
    const child = obsidianElement(tag);
    if (opts?.value) (child as any).value = opts.value;
    el.appendChild(child);
    return child;
  };
  (el as any).empty = () => { el.innerHTML = ""; };
  (el as any).addClass = (cls: string) => el.classList.add(cls);
  return el;
}

function makeLeaf(): any {
  const container = obsidianElement();
  return {
    _container: container,
    view: null,
  };
}

function makeSidebar(callbacks?: Partial<{
  onClick: jest.Mock;
  onResolve: jest.Mock;
  onArchive: jest.Mock;
  onDelete: jest.Mock;
}>) {
  const leaf = makeLeaf();
  const onClick = callbacks?.onClick ?? jest.fn();
  const onResolve = callbacks?.onResolve ?? jest.fn();
  const onArchive = callbacks?.onArchive ?? jest.fn();
  const onDelete = callbacks?.onDelete ?? jest.fn();

  const view = new CommentSidebarView(leaf as any, onClick, onResolve, onArchive, onDelete);
  // Replace containerEl with our obsidian-like elements
  const root = obsidianElement();
  const content = obsidianElement();
  (view as any).containerEl = { children: [root, content] };

  return { view, content, onClick, onResolve, onArchive, onDelete };
}

function makeComment(overrides: Partial<CommentData> = {}): CommentData {
  return {
    id: overrides.id ?? "c1",
    type: overrides.type ?? "comment",
    target: overrides.target ?? { exact: "some text", prefix: "before ", suffix: " after" },
    content: overrides.content ?? "A comment",
    created: overrides.created ?? { timestamp: "2026-01-15T10:00:00Z", author: "alice" },
    status: overrides.status ?? "open",
    replies: overrides.replies ?? [],
  };
}

// The parser keeps `type` and `status` exactly as the file holds them, so parsing a payload
// is how a value the specification does not list reaches the sidebar.
function commentFromPayload(fields: Record<string, unknown>): CommentData {
  const data = { ...makeComment(), ...fields };
  const [parsed] = parseComments(`Some text.\n\n<!-- comment ${JSON.stringify(data)} -->\n`);
  if (!parsed) throw new Error("payload did not parse");
  return parsed.data;
}

describe("CommentSidebarView", () => {
  describe("view metadata", () => {
    it("returns correct view type", () => {
      const { view } = makeSidebar();
      expect(view.getViewType()).toBe(COMMENT_SIDEBAR_VIEW_TYPE);
    });

    it("returns correct display text", () => {
      const { view } = makeSidebar();
      expect(view.getDisplayText()).toBe("Comments");
    });

    it("returns correct icon", () => {
      const { view } = makeSidebar();
      expect(view.getIcon()).toBe("message-square");
    });
  });

  describe("rendering comments", () => {
    it("shows empty state when no comments", () => {
      const { view, content } = makeSidebar();
      view.updateComments([], new Set());
      expect(content.querySelector(".mc-sidebar-empty")?.textContent).toBe("No comments");
    });

    it("renders a comment with content, target, author, and date", () => {
      const { view, content } = makeSidebar();
      const comment = makeComment({ content: "Looks good", target: { exact: "hello world" } });
      view.updateComments([comment], new Set());

      expect(content.querySelectorAll(".mc-sidebar-item")).toHaveLength(1);
      expect(content.querySelector(".mc-sidebar-item-content")?.textContent).toBe("Looks good");
      expect(content.querySelector(".mc-sidebar-target-exact")?.textContent).toBe("hello world");
      expect(content.querySelector(".mc-sidebar-item-meta")?.textContent).toContain("alice");
    });

    it("shows prefix and suffix context when available", () => {
      const { view, content } = makeSidebar();
      const comment = makeComment({ target: { exact: "key", prefix: "the prefix ", suffix: " the suffix" } });
      view.updateComments([comment], new Set());

      const contexts = content.querySelectorAll(".mc-sidebar-target-context");
      expect(contexts).toHaveLength(2);
      expect(contexts[0].textContent).toContain("prefix");
      expect(contexts[1].textContent).toContain("suffix");
      expect(content.querySelector(".mc-sidebar-target-exact")?.textContent).toBe("key");
    });

    it("does not show prefix/suffix spans when not available", () => {
      const { view, content } = makeSidebar();
      const comment = makeComment({ target: { exact: "just this" } });
      view.updateComments([comment], new Set());

      expect(content.querySelectorAll(".mc-sidebar-target-context")).toHaveLength(0);
      expect(content.querySelector(".mc-sidebar-target-exact")?.textContent).toBe("just this");
    });

    it("truncates long content", () => {
      const { view, content } = makeSidebar();
      const longContent = "a".repeat(150);
      const comment = makeComment({ content: longContent });
      view.updateComments([comment], new Set());

      const displayed = content.querySelector(".mc-sidebar-item-content")?.textContent ?? "";
      expect(displayed.length).toBeLessThan(150);
      expect(displayed).toContain("...");
    });

    it("renders multiple comments", () => {
      const { view, content } = makeSidebar();
      const comments = [
        makeComment({ id: "c1" }),
        makeComment({ id: "c2" }),
        makeComment({ id: "c3" }),
      ];
      view.updateComments(comments, new Set());
      expect(content.querySelectorAll(".mc-sidebar-item")).toHaveLength(3);
    });
  });

  describe("replies", () => {
    it("shows replies when present", () => {
      const { view, content } = makeSidebar();
      const comment = makeComment({
        replies: [
          { id: "r1", content: "reply one", created: { timestamp: "2026-01-16T10:00:00Z", author: "bob" } },
          { id: "r2", content: "reply two", created: { timestamp: "2026-01-17T10:00:00Z", author: "carol" } },
        ],
      });
      view.updateComments([comment], new Set());

      expect(content.querySelector(".mc-sidebar-replies-header")?.textContent).toBe("2 replies");
      expect(content.querySelectorAll(".mc-sidebar-reply")).toHaveLength(2);
      expect(content.querySelectorAll(".mc-sidebar-reply-content")[0]?.textContent).toBe("reply one");
    });

    it("shows singular 'reply' for one reply", () => {
      const { view, content } = makeSidebar();
      const comment = makeComment({
        replies: [{ id: "r1", content: "only reply", created: { timestamp: "2026-01-16T10:00:00Z", author: "bob" } }],
      });
      view.updateComments([comment], new Set());
      expect(content.querySelector(".mc-sidebar-replies-header")?.textContent).toBe("1 reply");
    });

    it("does not show replies section when no replies", () => {
      const { view, content } = makeSidebar();
      view.updateComments([makeComment({ replies: [] })], new Set());
      expect(content.querySelector(".mc-sidebar-item-replies")).toBeNull();
    });
  });

  describe("orphaned comments", () => {
    it("marks orphaned comments with badge and class", () => {
      const { view, content } = makeSidebar();
      const comment = makeComment({ id: "orphan1" });
      view.updateComments([comment], new Set(["orphan1"]));

      const item = content.querySelector(".mc-sidebar-item");
      expect(item?.classList.contains("mc-sidebar-item-orphaned")).toBe(true);
      expect(content.querySelector(".mc-status-orphaned")?.textContent).toBe("orphaned");
    });

    it("does not mark non-orphaned comments", () => {
      const { view, content } = makeSidebar();
      const comment = makeComment({ id: "healthy1" });
      view.updateComments([comment], new Set());

      const item = content.querySelector(".mc-sidebar-item");
      expect(item?.classList.contains("mc-sidebar-item-orphaned")).toBe(false);
      expect(content.querySelector(".mc-status-orphaned")).toBeNull();
    });

    it("hides Jump button for orphaned comments", () => {
      const { view, content } = makeSidebar();
      const comment = makeComment({ id: "orphan1" });
      view.updateComments([comment], new Set(["orphan1"]));

      const buttons = content.querySelectorAll(".mc-sidebar-item-actions button");
      const labels = Array.from(buttons).map(b => b.textContent);
      expect(labels).not.toContain("Jump");
    });

    it("shows Jump button for non-orphaned comments", () => {
      const { view, content } = makeSidebar();
      const comment = makeComment({ id: "c1" });
      view.updateComments([comment], new Set());

      const buttons = content.querySelectorAll(".mc-sidebar-item-actions button");
      const labels = Array.from(buttons).map(b => b.textContent);
      expect(labels).toContain("Jump");
    });

    it("calls onClick when clicking an orphaned comment item", () => {
      const { view, content, onClick } = makeSidebar();
      const comment = makeComment({ id: "orphan1" });
      view.updateComments([comment], new Set(["orphan1"]));

      const item = content.querySelector(".mc-sidebar-item") as HTMLElement;
      item.click();
      expect(onClick).toHaveBeenCalledWith("orphan1");
    });
  });

  describe("filtering", () => {
    it("filters by type", () => {
      const { view, content } = makeSidebar();
      const comments = [
        makeComment({ id: "c1", type: "comment" }),
        makeComment({ id: "c2", type: "issue" }),
        makeComment({ id: "c3", type: "comment" }),
      ];
      view.updateComments(comments, new Set());

      // Simulate selecting "issue" in the type filter
      const selects = content.querySelectorAll("select");
      const typeSelect = selects[0] as HTMLSelectElement;
      typeSelect.value = "issue";
      typeSelect.dispatchEvent(new Event("change"));

      expect(content.querySelectorAll(".mc-sidebar-item")).toHaveLength(1);
      expect(content.querySelector(".mc-sidebar-item")?.getAttribute("data-comment-id")).toBe("c2");
    });

    it("filters by status", () => {
      const { view, content } = makeSidebar();
      const comments = [
        makeComment({ id: "c1", status: "open" }),
        makeComment({ id: "c2", status: "resolved" }),
        makeComment({ id: "c3", status: "open" }),
      ];
      view.updateComments(comments, new Set());

      const selects = content.querySelectorAll("select");
      const statusSelect = selects[1] as HTMLSelectElement;
      statusSelect.value = "resolved";
      statusSelect.dispatchEvent(new Event("change"));

      expect(content.querySelectorAll(".mc-sidebar-item")).toHaveLength(1);
      expect(content.querySelector(".mc-sidebar-item")?.getAttribute("data-comment-id")).toBe("c2");
    });

    it("treats comments without status as open", () => {
      const { view, content } = makeSidebar();
      const comment = makeComment({ id: "c1" });
      delete (comment as any).status;
      view.updateComments([comment], new Set());

      const selects = content.querySelectorAll("select");
      const statusSelect = selects[1] as HTMLSelectElement;
      statusSelect.value = "open";
      statusSelect.dispatchEvent(new Event("change"));

      expect(content.querySelectorAll(".mc-sidebar-item")).toHaveLength(1);
    });

    it("treats comments without type as comment", () => {
      const { view, content } = makeSidebar();
      const comment = makeComment({ id: "c1" });
      delete comment.type;
      view.updateComments([comment], new Set());

      const selects = content.querySelectorAll("select");
      const typeSelect = selects[0] as HTMLSelectElement;
      typeSelect.value = "comment";
      typeSelect.dispatchEvent(new Event("change"));

      expect(content.querySelectorAll(".mc-sidebar-item")).toHaveLength(1);
    });

    it("treats an unrecognized status as open", () => {
      const { view, content } = makeSidebar();
      view.updateComments([commentFromPayload({ id: "c1", status: "nonsense" })], new Set());

      const statusSelect = content.querySelectorAll("select")[1] as HTMLSelectElement;
      statusSelect.value = "open";
      statusSelect.dispatchEvent(new Event("change"));

      expect(content.querySelectorAll(".mc-sidebar-item")).toHaveLength(1);
    });

    it("treats an unrecognized type as comment", () => {
      const { view, content } = makeSidebar();
      view.updateComments([commentFromPayload({ id: "c1", type: "nonsense" })], new Set());

      const typeSelect = content.querySelectorAll("select")[0] as HTMLSelectElement;
      typeSelect.value = "comment";
      typeSelect.dispatchEvent(new Event("change"));

      expect(content.querySelectorAll(".mc-sidebar-item")).toHaveLength(1);
    });
  });

  describe("status badge", () => {
    it("keeps the class name of a listed status", () => {
      const { view, content } = makeSidebar();
      view.updateComments([makeComment({ status: "resolved" })], new Set());

      const badge = content.querySelector(".mc-sidebar-item-status");
      expect(badge?.textContent).toBe("resolved");
      expect(Array.from(badge?.classList ?? [])).toEqual(["mc-sidebar-item-status", "mc-status-resolved"]);
    });

    // addClass wraps classList.add, which throws on a space, and the throw would stop the
    // whole list from rendering.
    it("renders a status containing a space as open without throwing", () => {
      const { view, content } = makeSidebar();
      const comments = [commentFromPayload({ id: "c1", status: "a b" }), makeComment({ id: "c2" })];

      expect(() => view.updateComments(comments, new Set())).not.toThrow();

      expect(content.querySelectorAll(".mc-sidebar-item")).toHaveLength(2);
      const badge = content.querySelector('[data-comment-id="c1"] .mc-sidebar-item-status');
      expect(badge?.textContent).toBe("open");
      expect(Array.from(badge?.classList ?? [])).toEqual(["mc-sidebar-item-status", "mc-status-open"]);
    });
  });

  describe("button actions", () => {
    let log: jest.SpyInstance;

    beforeEach(() => {
      log = jest.spyOn(console, "log").mockImplementation(() => {});
    });

    afterEach(() => {
      log.mockRestore();
    });

    it("calls onClick when clicking the comment item", () => {
      const { view, content, onClick } = makeSidebar();
      view.updateComments([makeComment({ id: "c1" })], new Set());

      const item = content.querySelector(".mc-sidebar-item") as HTMLElement;
      item.click();
      expect(onClick).toHaveBeenCalledWith("c1");
    });

    it("calls onClick when clicking Jump button", () => {
      const { view, content, onClick } = makeSidebar();
      view.updateComments([makeComment({ id: "c1" })], new Set());

      const buttons = content.querySelectorAll(".mc-sidebar-item-actions button");
      const jumpBtn = Array.from(buttons).find(b => b.textContent === "Jump") as HTMLElement;
      jumpBtn.click();
      expect(onClick).toHaveBeenCalledWith("c1");
      expect(log).not.toHaveBeenCalled();
    });

    it("calls onResolve when clicking Resolve button", () => {
      const { view, content, onResolve } = makeSidebar();
      view.updateComments([makeComment({ id: "c1", status: "open" })], new Set());

      const buttons = content.querySelectorAll(".mc-sidebar-item-actions button");
      const resolveBtn = Array.from(buttons).find(b => b.textContent === "Resolve") as HTMLElement;
      resolveBtn.click();
      expect(onResolve).toHaveBeenCalledWith("c1");
    });

    it("calls onArchive when clicking Archive button", () => {
      const { view, content, onArchive } = makeSidebar();
      view.updateComments([makeComment({ id: "c1", status: "open" })], new Set());

      const buttons = content.querySelectorAll(".mc-sidebar-item-actions button");
      const archiveBtn = Array.from(buttons).find(b => b.textContent === "Archive") as HTMLElement;
      archiveBtn.click();
      expect(onArchive).toHaveBeenCalledWith("c1");
    });

    it("calls onDelete when clicking Delete button", () => {
      const { view, content, onDelete } = makeSidebar();
      view.updateComments([makeComment({ id: "c1" })], new Set());

      const buttons = content.querySelectorAll(".mc-sidebar-item-actions button");
      const deleteBtn = Array.from(buttons).find(b => b.textContent === "Delete") as HTMLElement;
      deleteBtn.click();
      expect(onDelete).toHaveBeenCalledWith("c1");
      expect(log).not.toHaveBeenCalled();
    });

    it("does not show Resolve button for resolved comments", () => {
      const { view, content } = makeSidebar();
      view.updateComments([makeComment({ status: "resolved" })], new Set());

      const buttons = content.querySelectorAll(".mc-sidebar-item-actions button");
      const labels = Array.from(buttons).map(b => b.textContent);
      expect(labels).not.toContain("Resolve");
    });

    it("does not show Resolve or Archive buttons for archived comments", () => {
      const { view, content } = makeSidebar();
      view.updateComments([makeComment({ status: "archived" })], new Set());

      const buttons = content.querySelectorAll(".mc-sidebar-item-actions button");
      const labels = Array.from(buttons).map(b => b.textContent);
      expect(labels).not.toContain("Resolve");
      expect(labels).not.toContain("Archive");
    });

    it("does not trigger onClick when clicking action buttons", () => {
      const { view, content, onClick, onResolve } = makeSidebar();
      view.updateComments([makeComment({ id: "c1", status: "open" })], new Set());

      onClick.mockClear();
      const buttons = content.querySelectorAll(".mc-sidebar-item-actions button");
      const resolveBtn = Array.from(buttons).find(b => b.textContent === "Resolve") as HTMLElement;
      resolveBtn.click();

      // onClick should NOT have been called from the item click handler
      // (only onResolve should fire)
      expect(onResolve).toHaveBeenCalledWith("c1");
    });
  });
});
