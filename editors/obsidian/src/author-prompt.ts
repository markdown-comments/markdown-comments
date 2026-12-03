// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { Notice } from "obsidian";

export const AUTHOR_PROMPT_MESSAGE =
  "Comments will be unattributed. Set an author name in Settings \u2192 Markdown Comments.";

/** The slice of plugin settings this gate reads and writes. */
export interface AuthorPromptSettings {
  authorName: string;
  authorNamePromptSeen: boolean;
}

/**
 * Ask once, the first time a comment is created with no author name configured.
 *
 * Gated on an empty name *and* an unseen prompt. Gating on the empty name alone would
 * re-ask on every comment, which nags anyone who deliberately leaves their comments
 * unattributed, so the prompt is shown a single time and then never again regardless of
 * whether the name is subsequently set.
 *
 * `persist` and `notify` are injected so the gate can be tested without a live vault or
 * an Obsidian Notice.
 *
 * @returns whether the prompt was shown, which is what callers and tests assert on.
 */
export async function maybePromptForAuthorName(
  settings: AuthorPromptSettings,
  persist: () => Promise<void>,
  notify: (msg: string) => void = (msg) => { new Notice(msg, 8000); },
): Promise<boolean> {
  if (settings.authorName) return false;
  if (settings.authorNamePromptSeen) return false;

  // Recorded and persisted before notifying, so a throwing notifier cannot cause a
  // repeat prompt on the next comment.
  settings.authorNamePromptSeen = true;
  await persist();
  notify(AUTHOR_PROMPT_MESSAGE);
  return true;
}

/**
 * Run the gate from the popover's author callback, where the call is fire-and-forget, so
 * a rejection would go unhandled. The seen flag is recorded before notifying, so a failure
 * costs one missed notice and leaves nothing to retry.
 *
 * @returns what the gate returns, or false if the gate failed. It never rejects.
 */
export async function promptForAuthorNameSafely(
  settings: AuthorPromptSettings,
  persist: () => Promise<void>,
  notify?: (msg: string) => void,
): Promise<boolean> {
  try {
    return await maybePromptForAuthorName(settings, persist, notify);
  } catch (e) {
    console.warn("[mc] Author name prompt failed (non-fatal):", e);
    return false;
  }
}
