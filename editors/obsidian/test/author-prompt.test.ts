// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import {
  maybePromptForAuthorName,
  promptForAuthorNameSafely,
  AUTHOR_PROMPT_MESSAGE,
  type AuthorPromptSettings,
} from "../src/author-prompt";

function makeSettings(overrides: Partial<AuthorPromptSettings> = {}): AuthorPromptSettings {
  return { authorName: "", authorNamePromptSeen: false, ...overrides };
}

describe("maybePromptForAuthorName", () => {
  it("prompts when no author name is set and the prompt has not been seen", async () => {
    const settings = makeSettings();
    const persist = jest.fn().mockResolvedValue(undefined);
    const notify = jest.fn();

    await expect(maybePromptForAuthorName(settings, persist, notify)).resolves.toBe(true);
    expect(notify).toHaveBeenCalledWith(AUTHOR_PROMPT_MESSAGE);
  });

  it("persists the seen flag, so it cannot fire twice", async () => {
    const settings = makeSettings();
    const persist = jest.fn().mockResolvedValue(undefined);
    const notify = jest.fn();

    await maybePromptForAuthorName(settings, persist, notify);
    expect(settings.authorNamePromptSeen).toBe(true);
    expect(persist).toHaveBeenCalledTimes(1);

    await expect(maybePromptForAuthorName(settings, persist, notify)).resolves.toBe(false);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it("does not prompt when an author name is already set", async () => {
    const settings = makeSettings({ authorName: "Ada" });
    const persist = jest.fn().mockResolvedValue(undefined);
    const notify = jest.fn();

    await expect(maybePromptForAuthorName(settings, persist, notify)).resolves.toBe(false);
    expect(notify).not.toHaveBeenCalled();
    expect(persist).not.toHaveBeenCalled();
  });

  it("does not prompt when the prompt was already seen, even with no name set", async () => {
    // This is the case the second condition exists for: someone who deliberately leaves
    // comments unattributed must not be asked again on every comment.
    const settings = makeSettings({ authorNamePromptSeen: true });
    const notify = jest.fn();

    await expect(
      maybePromptForAuthorName(settings, jest.fn().mockResolvedValue(undefined), notify),
    ).resolves.toBe(false);
    expect(notify).not.toHaveBeenCalled();
  });

  it("persists before notifying, so a throwing notifier cannot cause a repeat", async () => {
    const settings = makeSettings();
    const persist = jest.fn().mockResolvedValue(undefined);
    const throwing = jest.fn(() => {
      throw new Error("Notice unavailable");
    });

    await expect(maybePromptForAuthorName(settings, persist, throwing)).rejects.toThrow(
      "Notice unavailable",
    );
    expect(settings.authorNamePromptSeen).toBe(true);
    expect(persist).toHaveBeenCalledTimes(1);

    await expect(
      maybePromptForAuthorName(settings, persist, jest.fn()),
    ).resolves.toBe(false);
  });
});

describe("promptForAuthorNameSafely", () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it("resolves to false and logs when the notifier throws", async () => {
    const settings = makeSettings();
    const persist = jest.fn().mockResolvedValue(undefined);
    const throwing = jest.fn(() => {
      throw new Error("Notice unavailable");
    });

    await expect(promptForAuthorNameSafely(settings, persist, throwing)).resolves.toBe(false);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("[mc]"),
      expect.objectContaining({ message: "Notice unavailable" }),
    );
  });

  it("still persists the seen flag when the notifier throws", async () => {
    const settings = makeSettings();
    const persist = jest.fn().mockResolvedValue(undefined);
    const throwing = jest.fn(() => {
      throw new Error("Notice unavailable");
    });

    await promptForAuthorNameSafely(settings, persist, throwing);
    expect(settings.authorNamePromptSeen).toBe(true);
    expect(persist).toHaveBeenCalledTimes(1);

    const notify = jest.fn();
    await expect(promptForAuthorNameSafely(settings, persist, notify)).resolves.toBe(false);
    expect(notify).not.toHaveBeenCalled();
  });

  it("resolves to false and logs when persisting the flag rejects", async () => {
    const settings = makeSettings();
    const persist = jest.fn().mockRejectedValue(new Error("vault write failed"));
    const notify = jest.fn();

    await expect(promptForAuthorNameSafely(settings, persist, notify)).resolves.toBe(false);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("[mc]"),
      expect.objectContaining({ message: "vault write failed" }),
    );
    expect(notify).not.toHaveBeenCalled();
  });

  it("returns what the gate returns when nothing fails", async () => {
    const persist = jest.fn().mockResolvedValue(undefined);
    const notify = jest.fn();

    await expect(promptForAuthorNameSafely(makeSettings(), persist, notify)).resolves.toBe(true);
    expect(notify).toHaveBeenCalledWith(AUTHOR_PROMPT_MESSAGE);
    await expect(
      promptForAuthorNameSafely(makeSettings({ authorName: "Ada" }), persist, notify),
    ).resolves.toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });
});
