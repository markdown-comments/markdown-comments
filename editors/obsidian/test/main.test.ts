/**
 * @jest-environment jsdom
 */

// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import MarkdownCommentsPlugin, { applyMarkdownWithScrollPreservation } from "../src/main";
import { MarkdownView } from "obsidian";
import { COMMENT_SIDEBAR_VIEW_TYPE } from "../src/comment-sidebar";
import { parseComments, resolveTargets } from "@markdown-comments/core";
import { commentIdsAtClick } from "../src/editor-extension";

jest.mock("@markdown-comments/core", () => ({
  CommentStore: jest.fn(() => ({})),
  parseComments: jest.fn(() => []),
  resolveTargets: jest.fn(() => new Map()),
  updateComment: jest.fn((md: string) => md),
  deleteComment: jest.fn((md: string) => md),
}));

jest.mock("../src/settings", () => ({
  DEFAULT_SETTINGS: { highlightOpacity: 0.3, showResolved: false, showArchived: false, authorName: "" },
  MCSettingTab: jest.fn(),
}));

jest.mock("../src/editor-extension", () => ({
  commentHighlighter: jest.fn(() => []),
  commentGutter: jest.fn(() => []),
  commentHider: [],
  commentIdsAtClick: jest.fn(() => []),
}));

jest.mock("../src/comment-popover", () => ({
  CommentPopover: jest.fn(() => ({
    isVisible: false,
    showForComments: jest.fn(),
    showCreate: jest.fn(),
    destroy: jest.fn(),
  })),
}));

jest.mock("../src/comment-sidebar", () => ({
  COMMENT_SIDEBAR_VIEW_TYPE: "markdown-comments-sidebar",
  CommentSidebarView: jest.fn(),
}));

describe("MarkdownCommentsPlugin.onunload", () => {
  it("detaches sidebar leaves", () => {
    const plugin = new MarkdownCommentsPlugin() as any;
    const mockLeaf = { detach: jest.fn() };
    plugin.app = {
      workspace: {
        getLeavesOfType: jest.fn((type: string) =>
          type === COMMENT_SIDEBAR_VIEW_TYPE ? [mockLeaf] : []
        ),
      },
    };
    plugin.popover = { destroy: jest.fn() };

    plugin.onunload();

    expect(plugin.app.workspace.getLeavesOfType).toHaveBeenCalledWith(COMMENT_SIDEBAR_VIEW_TYPE);
    expect(mockLeaf.detach).toHaveBeenCalled();
  });
});

describe("applyMarkdownWithScrollPreservation", () => {
  it("should preserve cursor and scroll position when updating markdown", () => {
    const mockEditor = {
      cursor: { line: 5, ch: 10 },
      scrollInfo: { left: 0, top: 200 },
      value: "",
      getCursor: jest.fn(function(this: any) { return this.cursor; }),
      getScrollInfo: jest.fn(function(this: any) { return this.scrollInfo; }),
      setValue: jest.fn(function(this: any, val: string) { this.value = val; }),
      setCursor: jest.fn(function(this: any, cursor: any) { this.cursor = cursor; }),
      scrollTo: jest.fn(function(this: any, left: number, top: number) { 
        this.scrollInfo = { left, top }; 
      }),
    };

    applyMarkdownWithScrollPreservation(mockEditor, "new markdown content");

    expect(mockEditor.getCursor).toHaveBeenCalled();
    expect(mockEditor.getScrollInfo).toHaveBeenCalled();
    expect(mockEditor.setValue).toHaveBeenCalledWith("new markdown content");
    expect(mockEditor.setCursor).toHaveBeenCalledWith({ line: 5, ch: 10 });
    expect(mockEditor.scrollTo).toHaveBeenCalledWith(0, 200);
  });
});

const mockParseComments = parseComments as jest.Mock;
const mockResolveTargets = resolveTargets as jest.Mock;

function makePlugin() {
  const plugin = new MarkdownCommentsPlugin() as any;
  const mockEditor = {
    getValue: jest.fn(() => "some markdown"),
    setValue: jest.fn(),
    getCursor: jest.fn(() => ({ line: 0, ch: 0 })),
    setCursor: jest.fn(),
    getScrollInfo: jest.fn(() => ({ left: 0, top: 0 })),
    scrollTo: jest.fn(),
    offsetToPos: jest.fn(() => ({ line: 0, ch: 0 })),
    scrollIntoView: jest.fn(),
    posToOffset: jest.fn(() => 0),
    getSelection: jest.fn(() => ""),
    cm: undefined,
  };
  const mockMarkdownView = {
    editor: mockEditor,
    leaf: { view: null as any },
  };
  // Self-reference: leaf.view must point back to the view for getValidView() staleness check
  mockMarkdownView.leaf.view = mockMarkdownView;

  plugin.popover = {
    isVisible: false,
    showForComments: jest.fn(),
    showCreate: jest.fn(),
    destroy: jest.fn(),
  };
  plugin.app = {
    workspace: {
      getActiveViewOfType: jest.fn(() => null),
      setActiveLeaf: jest.fn(),
      getLeavesOfType: jest.fn(() => []),
    },
  };
  return { plugin, mockEditor, mockMarkdownView };
}

describe("lastActiveMarkdownView retention", () => {
  it("getActiveMarkdown uses lastActiveMarkdownView when no active MarkdownView", () => {
    const { plugin, mockMarkdownView } = makePlugin();
    plugin.lastActiveMarkdownView = mockMarkdownView;
    plugin.app.workspace.getActiveViewOfType.mockReturnValue(null);

    const md = plugin.getActiveMarkdown();
    expect(md).toBe("some markdown");
    expect(mockMarkdownView.editor.getValue).toHaveBeenCalled();
  });

  it("getActiveMarkdown returns empty string when no view available", () => {
    const { plugin } = makePlugin();
    plugin.lastActiveMarkdownView = undefined;
    plugin.app.workspace.getActiveViewOfType.mockReturnValue(null);

    expect(plugin.getActiveMarkdown()).toBe("");
  });

  it("clears stale lastActiveMarkdownView when leaf is detached", () => {
    const { plugin, mockMarkdownView } = makePlugin();
    plugin.lastActiveMarkdownView = mockMarkdownView;
    // Simulate detached leaf: leaf.view no longer points to the cached view
    mockMarkdownView.leaf.view = {};
    plugin.app.workspace.getActiveViewOfType.mockReturnValue(null);

    expect(plugin.getActiveMarkdown()).toBe("");
    expect(plugin.lastActiveMarkdownView).toBeUndefined();
  });

  it("falls back to active MarkdownView when cached view is stale", () => {
    const { plugin, mockMarkdownView } = makePlugin();
    plugin.lastActiveMarkdownView = mockMarkdownView;
    // Simulate detached leaf
    mockMarkdownView.leaf.view = {};

    const freshEditor = { getValue: jest.fn(() => "fresh markdown") };
    const freshView = { editor: freshEditor, leaf: { view: null as any } };
    freshView.leaf.view = freshView;
    plugin.app.workspace.getActiveViewOfType.mockReturnValue(freshView);

    expect(plugin.getActiveMarkdown()).toBe("fresh markdown");
    expect(plugin.lastActiveMarkdownView).toBeUndefined();
  });

  it("applyMarkdown does not write to a stale/detached view", () => {
    const { plugin, mockMarkdownView, mockEditor } = makePlugin();
    plugin.lastActiveMarkdownView = mockMarkdownView;
    // Simulate detached leaf
    mockMarkdownView.leaf.view = {};
    plugin.app.workspace.getActiveViewOfType.mockReturnValue(null);

    plugin.applyMarkdown("should not be written");

    expect(mockEditor.setValue).not.toHaveBeenCalled();
    expect(plugin.lastActiveMarkdownView).toBeUndefined();
  });
});

describe("onActiveLeafChange", () => {
  const nonMarkdownLeaf = (view: unknown) => ({ view });

  it("keeps the cached view when a non-markdown leaf is focused", () => {
    // Focusing the comments sidebar looks exactly like this
    const { plugin, mockMarkdownView } = makePlugin();
    plugin.lastActiveMarkdownView = mockMarkdownView;
    plugin.app.workspace.getActiveViewOfType.mockReturnValue(null);

    plugin.onActiveLeafChange(nonMarkdownLeaf({}));

    expect(plugin.lastActiveMarkdownView).toBe(mockMarkdownView);
    expect(plugin.getActiveMarkdown()).toBe("some markdown");
  });

  it("keeps the cached view when the leaf is null", () => {
    const { plugin, mockMarkdownView } = makePlugin();
    plugin.lastActiveMarkdownView = mockMarkdownView;

    plugin.onActiveLeafChange(null);

    expect(plugin.lastActiveMarkdownView).toBe(mockMarkdownView);
  });

  it("caches the view when a markdown leaf is focused", () => {
    const { plugin } = makePlugin();
    const view = new MarkdownView();
    (view as any).editor = { getValue: jest.fn(() => "new doc") };
    (view as any).leaf = { view };

    plugin.onActiveLeafChange({ view });

    expect(plugin.lastActiveMarkdownView).toBe(view);
  });
});

describe("jumpToComment", () => {
  afterEach(() => {
    mockParseComments.mockReset();
    mockParseComments.mockReturnValue([]);
    mockResolveTargets.mockReset();
    mockResolveTargets.mockReturnValue(new Map());
  });

  it("shows popover for resolved comment after scrolling", () => {
    jest.useFakeTimers();
    const { plugin, mockMarkdownView } = makePlugin();
    plugin.lastActiveMarkdownView = mockMarkdownView;

    const fakeComment = { data: { id: "c1", target: { exact: "text" } }, sourceOffset: 0, sourceLength: 10 };
    mockParseComments.mockReturnValue([fakeComment]);
    mockResolveTargets.mockReturnValue(new Map([
      ["c1", { commentId: "c1", sourceOffset: 50, sourceLength: 4, confidence: "exact" }],
    ]));

    plugin.jumpToComment("c1");

    // Scrolls to position
    expect(mockMarkdownView.editor.setCursor).toHaveBeenCalled();
    expect(mockMarkdownView.editor.scrollIntoView).toHaveBeenCalled();

    // Popover not shown yet (waiting for setTimeout)
    expect(plugin.popover.showForComments).not.toHaveBeenCalled();

    jest.advanceTimersByTime(150);

    // Popover shown centred horizontally and a third of the way down the viewport
    expect(plugin.popover.showForComments).toHaveBeenCalledWith(
      ["c1"],
      expect.any(MouseEvent)
    );

    jest.useRealTimers();
  });

  it("shows popover immediately for orphaned comment without scrolling", () => {
    const { plugin, mockMarkdownView } = makePlugin();
    plugin.lastActiveMarkdownView = mockMarkdownView;

    const fakeComment = { data: { id: "c1", target: { exact: "deleted text" } }, sourceOffset: 0, sourceLength: 10 };
    mockParseComments.mockReturnValue([fakeComment]);
    mockResolveTargets.mockReturnValue(new Map()); // not resolved = orphaned

    plugin.jumpToComment("c1");

    // Does not scroll
    expect(mockMarkdownView.editor.setCursor).not.toHaveBeenCalled();

    // Popover shown immediately (no setTimeout)
    expect(plugin.popover.showForComments).toHaveBeenCalledWith(
      ["c1"],
      expect.any(MouseEvent)
    );
  });

  it("does nothing when no markdown view is available", () => {
    const { plugin } = makePlugin();
    plugin.lastActiveMarkdownView = undefined;
    plugin.app.workspace.getActiveViewOfType.mockReturnValue(null);
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});

    try {
      plugin.jumpToComment("c1");

      expect(plugin.popover.showForComments).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("no Markdown view is open"), "c1");
    } finally {
      warn.mockRestore();
    }
  });

  it("uses setActiveLeaf with focus:false to avoid dismissing popover", () => {
    jest.useFakeTimers();
    const { plugin, mockMarkdownView } = makePlugin();
    plugin.lastActiveMarkdownView = mockMarkdownView;

    const fakeComment = { data: { id: "c1", target: { exact: "text" } }, sourceOffset: 0, sourceLength: 10 };
    mockParseComments.mockReturnValue([fakeComment]);
    mockResolveTargets.mockReturnValue(new Map([
      ["c1", { commentId: "c1", sourceOffset: 50, sourceLength: 4, confidence: "exact" }],
    ]));

    plugin.jumpToComment("c1");

    expect(plugin.app.workspace.setActiveLeaf).toHaveBeenCalledWith(
      mockMarkdownView.leaf,
      { focus: false }
    );

    jest.useRealTimers();
  });
});

describe("applyMarkdown", () => {
  it("applies markdown to lastActiveMarkdownView when no active MarkdownView", () => {
    const { plugin, mockMarkdownView, mockEditor } = makePlugin();
    plugin.lastActiveMarkdownView = mockMarkdownView;
    plugin.app.workspace.getActiveViewOfType.mockReturnValue(null);

    plugin.applyMarkdown("updated markdown");

    expect(mockEditor.setValue).toHaveBeenCalledWith("updated markdown");
  });

  it("does not throw when no view is available", () => {
    const { plugin, mockEditor } = makePlugin();
    plugin.lastActiveMarkdownView = undefined;
    plugin.app.workspace.getActiveViewOfType.mockReturnValue(null);

    plugin.applyMarkdown("updated markdown");

    expect(mockEditor.setValue).not.toHaveBeenCalled();
  });
});

describe("onDocumentClick", () => {
  const mockCommentIdsAtClick = commentIdsAtClick as jest.Mock;

  afterEach(() => {
    mockCommentIdsAtClick.mockReset();
    mockCommentIdsAtClick.mockReturnValue([]);
  });

  /** A plugin whose active note's editor wraps `cm`, as Obsidian's Editor does. */
  function pluginWithEditor(settings: { showResolved: boolean; showArchived: boolean }) {
    const { plugin } = makePlugin();
    plugin.settings = settings;
    const cm = { dom: document.createElement("div"), posAtCoords: jest.fn(() => 0) };
    plugin.app.workspace.getActiveViewOfType.mockReturnValue({ editor: { cm, getValue: () => "" } });
    return { plugin, cm };
  }

  function click(plugin: ReturnType<typeof makePlugin>["plugin"], target: Element): MouseEvent {
    let event: MouseEvent | undefined;
    target.addEventListener("click", (e) => {
      event = e as MouseEvent;
      plugin.onDocumentClick(e);
    }, { once: true });
    target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    return event!;
  }

  it("asks the fallback with the visibility settings current at the click", () => {
    const { plugin, cm } = pluginWithEditor({ showResolved: false, showArchived: false });
    const line = cm.dom.appendChild(document.createElement("div"));

    const first = click(plugin, line);
    expect(mockCommentIdsAtClick).toHaveBeenLastCalledWith(cm, first, false, false, plugin.store);

    plugin.settings.showResolved = true;
    const second = click(plugin, line);
    expect(mockCommentIdsAtClick).toHaveBeenLastCalledWith(cm, second, true, false, plugin.store);
  });

  it("opens only what the fallback returns", () => {
    const { plugin, cm } = pluginWithEditor({ showResolved: false, showArchived: false });
    const line = cm.dom.appendChild(document.createElement("div"));

    click(plugin, line);
    expect(plugin.popover.showForComments).not.toHaveBeenCalled();

    mockCommentIdsAtClick.mockReturnValue(["c1"]);
    const event = click(plugin, line);
    expect(plugin.popover.showForComments).toHaveBeenCalledWith(["c1"], event);
  });

  it("opens a highlight's comments without the fallback", () => {
    const { plugin, cm } = pluginWithEditor({ showResolved: false, showArchived: false });
    const highlight = cm.dom.appendChild(document.createElement("span"));
    highlight.className = "mc-highlight";
    highlight.setAttribute("data-comment-ids", "a,b");
    const inner = highlight.appendChild(document.createElement("span"));

    const event = click(plugin, inner);

    expect(plugin.popover.showForComments).toHaveBeenCalledWith(["a", "b"], event);
    expect(mockCommentIdsAtClick).not.toHaveBeenCalled();
  });
});

describe("console output", () => {
  let log: jest.SpyInstance;
  let warn: jest.SpyInstance;

  beforeEach(() => {
    log = jest.spyOn(console, "log").mockImplementation(() => {});
    warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    log.mockRestore();
    warn.mockRestore();
    mockParseComments.mockReset();
    mockParseComments.mockReturnValue([]);
    mockResolveTargets.mockReset();
    mockResolveTargets.mockReturnValue(new Map());
    jest.useRealTimers();
  });

  /** Runs onload against stubbed Plugin methods, and keeps the commands it registers by id. */
  async function loadPlugin() {
    const made = makePlugin();
    const { plugin } = made;
    const commands = new Map<string, any>();
    plugin.loadData = jest.fn(async () => ({}));
    plugin.registerEditorExtension = jest.fn();
    plugin.registerDomEvent = jest.fn();
    plugin.register = jest.fn();
    plugin.addCommand = jest.fn((command: any) => commands.set(command.id, command));
    plugin.addSettingTab = jest.fn();
    plugin.registerView = jest.fn();
    plugin.registerEvent = jest.fn();
    plugin.app.workspace.on = jest.fn();
    await plugin.onload();
    return { ...made, commands };
  }

  it("checks for and adds a comment on a selection without logging", async () => {
    const { plugin, mockEditor, mockMarkdownView, commands } = await loadPlugin();
    const addComment = commands.get("add-comment");

    try {
      expect(addComment.checkCallback(true)).toBe(false);

      plugin.app.workspace.getActiveViewOfType.mockReturnValue(mockMarkdownView);
      mockEditor.getSelection.mockReturnValue("chosen text");
      expect(addComment.checkCallback(true)).toBe(true);
      expect(addComment.checkCallback(false)).toBe(true);

      expect(plugin.popover.showCreate).toHaveBeenCalledWith(
        300, 200, "chosen text", expect.any(Number), expect.any(String), expect.any(String)
      );
      expect(log).not.toHaveBeenCalled();
    } finally {
      plugin.onunload();
      document.querySelectorAll(".mc-gutter-add-btn").forEach(el => el.remove());
    }
  });

  it("jumps to a resolved comment and opens an orphaned one without logging", () => {
    jest.useFakeTimers();
    const { plugin, mockMarkdownView } = makePlugin();
    plugin.lastActiveMarkdownView = mockMarkdownView;
    mockParseComments.mockReturnValue([
      { data: { id: "c1", target: { exact: "text" } } },
      { data: { id: "c2", target: { exact: "deleted text" } } },
    ]);
    mockResolveTargets.mockReturnValue(new Map([
      ["c1", { commentId: "c1", sourceOffset: 50, sourceLength: 4, confidence: "exact" }],
    ]));

    plugin.jumpToComment("c1");
    jest.advanceTimersByTime(150);
    plugin.jumpToComment("c2");

    expect(plugin.popover.showForComments).toHaveBeenCalledTimes(2);
    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("warns when a jump finds no markdown view", () => {
    const { plugin } = makePlugin();
    plugin.lastActiveMarkdownView = undefined;

    plugin.jumpToComment("c1");

    expect(plugin.popover.showForComments).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("no Markdown view is open"), "c1");
    expect(log).not.toHaveBeenCalled();
  });

  it("warns when a jump finds no comment with the id", () => {
    const { plugin, mockMarkdownView } = makePlugin();
    plugin.lastActiveMarkdownView = mockMarkdownView;
    mockParseComments.mockReturnValue([{ data: { id: "other", target: { exact: "text" } } }]);

    plugin.jumpToComment("c1");

    expect(plugin.popover.showForComments).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("no comment with this id"), "c1");
    expect(log).not.toHaveBeenCalled();
  });

  it("deletes a comment from the sidebar without logging", () => {
    jest.useFakeTimers();
    const { plugin, mockMarkdownView, mockEditor } = makePlugin();
    plugin.lastActiveMarkdownView = mockMarkdownView;

    plugin.deleteCommentFromSidebar("c1");

    expect(mockEditor.setValue).toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("warns when a delete from the sidebar finds no markdown view", () => {
    const { plugin, mockEditor } = makePlugin();
    plugin.lastActiveMarkdownView = undefined;

    plugin.deleteCommentFromSidebar("c1");

    expect(mockEditor.setValue).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("no Markdown view is open"), "c1");
    expect(log).not.toHaveBeenCalled();
  });
});
