/**
 * @jest-environment jsdom
 */

// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { CommentPopover } from "../src/comment-popover";

jest.mock("@markdown-comments/core", () => {
  const { effectiveStatus, effectiveType } = jest.requireActual<typeof import("@markdown-comments/core")>("@markdown-comments/core");
  return {
    parseComments: jest.fn(() => []),
    addComment: jest.fn((md: string) => md),
    updateComment: jest.fn((md: string) => md),
    deleteComment: jest.fn((md: string) => md),
    addReply: jest.fn((md: string) => md),
    effectiveStatus,
    effectiveType,
  };
});

import { parseComments, deleteComment, updateComment, addReply } from "@markdown-comments/core";
const mockParseComments = parseComments as jest.Mock;
const mockDeleteComment = deleteComment as jest.Mock;
const mockUpdateComment = updateComment as jest.Mock;
const mockAddReply = addReply as jest.Mock;

describe("CommentPopover", () => {
  afterEach(() => {
    mockParseComments.mockReset();
    mockParseComments.mockReturnValue([]);
  });

  it("destroy() removes the mousedown listener from document", () => {
    const addSpy = jest.spyOn(document, "addEventListener");
    const removeSpy = jest.spyOn(document, "removeEventListener");

    const popover = new CommentPopover(jest.fn(), jest.fn(() => ""), jest.fn(() => ""));

    const mousedownCall = addSpy.mock.calls.find(([event]) => event === "mousedown");
    expect(mousedownCall).toBeDefined();

    popover.destroy();

    const removeMousedownCall = removeSpy.mock.calls.find(([event]) => event === "mousedown");
    expect(removeMousedownCall).toBeDefined();
    expect(removeMousedownCall![1]).toBe(mousedownCall![1]);

    addSpy.mockRestore();
    removeSpy.mockRestore();
  });

  it("removes mc-popover-exit class when showForComments is called during hide animation", () => {
    const fakeComment = {
      data: { id: "c1", type: "comment", content: "test", target: { exact: "x" }, created: { timestamp: "2026-01-01T00:00:00Z", author: "a" }, status: "open", replies: [] },
      raw: "",
      blockOffset: 0,
    };
    mockParseComments.mockReturnValue([fakeComment]);

    const popover = new CommentPopover(jest.fn(), jest.fn(() => "md"), jest.fn(() => "author"));
    const el = (popover as any).el as HTMLElement;

    // First show
    popover.showForComments(["c1"], new MouseEvent("click", { clientX: 100, clientY: 100 }));
    expect(el.style.display).toBe("block");
    expect(el.classList.contains("mc-popover-visible")).toBe(true);

    // Hide starts the exit animation
    popover.hide();
    expect(el.classList.contains("mc-popover-exit")).toBe(true);

    // Re-show before the 150ms timer completes
    popover.showForComments(["c1"], new MouseEvent("click", { clientX: 200, clientY: 200 }));
    expect(el.classList.contains("mc-popover-exit")).toBe(false);
    expect(el.classList.contains("mc-popover-visible")).toBe(true);
    expect(el.style.display).toBe("block");

    popover.destroy();
  });

  it("opens the create form without writing to the console log", () => {
    const log = jest.spyOn(console, "log").mockImplementation(() => {});
    const popover = new CommentPopover(jest.fn(), jest.fn(() => "md"), jest.fn(() => "author"));

    try {
      const el = document.querySelector<HTMLElement>(".mc-popover");
      if (!el) throw new Error("the popover element is not in the document");
      popover.showCreate(100, 200, "the selected text", 0, "before ", " after");

      expect(el.style.display).toBe("block");
      expect(el.querySelector(".mc-create-form textarea")).not.toBeNull();
      expect(log).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
      popover.destroy();
    }
  });

  describe("stacked comments - popover stays open on actions", () => {
    function makeFakeComment(id: string, status = "open") {
      return {
        data: { id, type: "comment", content: `content-${id}`, target: { exact: "x" }, created: { timestamp: "2026-01-01T00:00:00Z", author: "a" }, status, replies: [] },
        sourceOffset: 0,
        sourceLength: 10,
      };
    }

    function showStacked(popover: CommentPopover, ids: string[], comments: any[]) {
      mockParseComments.mockReturnValue(comments);
      popover.showForComments(ids, new MouseEvent("click", { clientX: 100, clientY: 100 }));
    }

    it("stays open after deleting one comment when multiple remain", () => {
      const c1 = makeFakeComment("c1");
      const c2 = makeFakeComment("c2");
      const c3 = makeFakeComment("c3");
      const onMutate = jest.fn();
      const popover = new CommentPopover(onMutate, jest.fn(() => "md"), jest.fn(() => "author"));
      const el = (popover as any).el as HTMLElement;

      showStacked(popover, ["c1", "c2", "c3"], [c1, c2, c3]);
      expect(el.style.display).toBe("block");
      expect(el.querySelectorAll(".mc-comment-section")).toHaveLength(3);

      // After delete, markdown will only have c2 and c3
      mockParseComments.mockReturnValue([c2, c3]);
      const deleteBtn = Array.from(el.querySelectorAll(".mc-actions button"))
        .find(b => b.textContent === "Delete" && b.closest(".mc-comment-section")?.querySelector(".mc-body")?.textContent === "content-c1") as HTMLElement;
      deleteBtn.click();

      expect(onMutate).toHaveBeenCalled();
      expect(el.style.display).toBe("block"); // still open
      expect(el.querySelectorAll(".mc-comment-section")).toHaveLength(2);

      popover.destroy();
    });

    it("closes after deleting the last remaining comment", () => {
      jest.useFakeTimers();
      const c1 = makeFakeComment("c1");
      const onMutate = jest.fn();
      const popover = new CommentPopover(onMutate, jest.fn(() => "md"), jest.fn(() => "author"));
      const el = (popover as any).el as HTMLElement;

      // Show single comment
      showStacked(popover, ["c1"], [c1]);
      expect(el.style.display).toBe("block");

      const deleteBtn = Array.from(el.querySelectorAll(".mc-actions button"))
        .find(b => b.textContent === "Delete") as HTMLElement;
      deleteBtn.click();

      // Should start hiding
      expect(el.classList.contains("mc-popover-exit")).toBe(true);
      jest.advanceTimersByTime(150);
      expect(el.style.display).toBe("none");

      popover.destroy();
      jest.useRealTimers();
    });

    it("stays open after resolving a comment when multiple are shown", () => {
      const c1 = makeFakeComment("c1", "open");
      const c2 = makeFakeComment("c2", "open");
      const onMutate = jest.fn();
      const popover = new CommentPopover(onMutate, jest.fn(() => "md"), jest.fn(() => "author"));
      const el = (popover as any).el as HTMLElement;

      showStacked(popover, ["c1", "c2"], [c1, c2]);

      // After resolve, c1 will be resolved
      const c1Resolved = makeFakeComment("c1", "resolved");
      mockParseComments.mockReturnValue([c1Resolved, c2]);

      const resolveBtn = Array.from(el.querySelectorAll(".mc-actions button"))
        .find(b => b.textContent === "Resolve") as HTMLElement;
      resolveBtn.click();

      expect(onMutate).toHaveBeenCalled();
      expect(el.style.display).toBe("block"); // still open
      expect(el.querySelectorAll(".mc-comment-section")).toHaveLength(2);

      popover.destroy();
    });

    it("repositions from its anchor point after re-rendering", () => {
      const c1 = makeFakeComment("c1", "open");
      const c2 = makeFakeComment("c2", "open");
      const popover = new CommentPopover(jest.fn(), jest.fn(() => "md"), jest.fn(() => "author"));
      const el = (popover as any).el as HTMLElement;

      showStacked(popover, ["c1", "c2"], [c1, c2]);
      const positionSpy = jest.spyOn(popover as any, "position");

      mockParseComments.mockReturnValue([makeFakeComment("c1", "resolved"), c2]);
      const resolveBtn = Array.from(el.querySelectorAll(".mc-actions button"))
        .find(b => b.textContent === "Resolve") as HTMLElement;
      resolveBtn.click();

      expect(el.querySelectorAll(".mc-comment-section")).toHaveLength(2);
      expect(positionSpy).toHaveBeenCalledWith(100, 100);

      popover.destroy();
    });

    it("stays open after sending a reply when multiple are shown", () => {
      const c1 = makeFakeComment("c1");
      const c2 = makeFakeComment("c2");
      const onMutate = jest.fn();
      const popover = new CommentPopover(onMutate, jest.fn(() => "md"), jest.fn(() => "author"));
      const el = (popover as any).el as HTMLElement;

      showStacked(popover, ["c1", "c2"], [c1, c2]);

      // Click Reply on first comment
      const replyBtn = Array.from(el.querySelectorAll(".mc-actions button"))
        .find(b => b.textContent === "Reply") as HTMLElement;
      replyBtn.click();

      const textarea = el.querySelector(".mc-reply-form textarea") as HTMLTextAreaElement;
      textarea.value = "my reply";

      // After reply, c1 will have a reply
      const c1WithReply = { ...c1, data: { ...c1.data, replies: [{ id: "r1", content: "my reply", created: { timestamp: "2026-01-01T00:00:00Z", author: "a" } }] } };
      mockParseComments.mockReturnValue([c1WithReply, c2]);

      const sendBtn = el.querySelector(".mc-reply-form .mc-submit") as HTMLElement;
      sendBtn.click();

      expect(onMutate).toHaveBeenCalled();
      expect(el.style.display).toBe("block"); // still open

      popover.destroy();
    });

    it("closes after action on single comment", () => {
      jest.useFakeTimers();
      const c1 = makeFakeComment("c1", "open");
      const onMutate = jest.fn();
      const popover = new CommentPopover(onMutate, jest.fn(() => "md"), jest.fn(() => "author"));
      const el = (popover as any).el as HTMLElement;

      showStacked(popover, ["c1"], [c1]);

      const c1Resolved = makeFakeComment("c1", "resolved");
      mockParseComments.mockReturnValue([c1Resolved]);

      const resolveBtn = Array.from(el.querySelectorAll(".mc-actions button"))
        .find(b => b.textContent === "Resolve") as HTMLElement;
      resolveBtn.click();

      expect(el.classList.contains("mc-popover-exit")).toBe(true);
      jest.advanceTimersByTime(150);
      expect(el.style.display).toBe("none");

      popover.destroy();
      jest.useRealTimers();
    });
  });
});
