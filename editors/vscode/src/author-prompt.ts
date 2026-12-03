// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// This module deliberately does not import `vscode`, so that it is loadable under the
// unit test runner. The caller supplies the notification, which is the only part that
// needs the editor API.

export const AUTHOR_PROMPT_SEEN_KEY = 'markdownComments.authorNamePromptSeen'

export const AUTHOR_PROMPT_MESSAGE =
  'Comments will be unattributed. Set an author name to have your comments credited to you.'

/**
 * The slice of `vscode.ExtensionContext.globalState` this gate needs.
 *
 * Extension state rather than user configuration, so it does not appear in the settings
 * UI the way a `getConfiguration` key would.
 */
export interface PromptSeenStore {
  get(key: string): boolean | undefined
  // PromiseLike rather than Promise, so that vscode.Memento satisfies this structurally:
  // its update() returns vscode's own Thenable.
  update(key: string, value: boolean): PromiseLike<void>
}

/**
 * Ask once, the first time a comment is created with no author name configured.
 *
 * Gated on an empty name *and* an unseen prompt. Gating on the empty name alone would
 * re-ask on every comment, which nags anyone who deliberately leaves their comments
 * unattributed, so the prompt is shown a single time and then never again regardless of
 * whether the name is subsequently set.
 *
 * @returns whether the prompt was shown, which is what callers and tests assert on.
 */
export async function maybePromptForAuthorName(
  authorName: string,
  store: PromptSeenStore,
  notify: (msg: string) => Promise<void>,
): Promise<boolean> {
  if (authorName) return false
  if (store.get(AUTHOR_PROMPT_SEEN_KEY)) return false

  // Recorded before notifying, so a throwing notifier cannot cause a repeat prompt.
  await store.update(AUTHOR_PROMPT_SEEN_KEY, true)
  await notify(AUTHOR_PROMPT_MESSAGE)
  return true
}

/**
 * Run the gate from comment creation, where the call is fire-and-forget, so a rejection
 * would go unhandled. The seen flag is recorded before notifying, so a failure costs one
 * missed message and leaves nothing to retry. `log` is injected because the output
 * channel needs the editor API.
 *
 * @returns what the gate returns, or false if the gate failed. It never rejects.
 */
export async function promptForAuthorNameSafely(
  authorName: string,
  store: PromptSeenStore,
  notify: (msg: string) => Promise<void>,
  log: (msg: string) => void,
): Promise<boolean> {
  try {
    return await maybePromptForAuthorName(authorName, store, notify)
  } catch (e) {
    log(`Author name prompt failed (non-fatal): ${e}`)
    return false
  }
}
