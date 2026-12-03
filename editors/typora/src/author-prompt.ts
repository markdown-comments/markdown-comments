// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import type { PluginSettingsLike } from './types'
import { showShortNotice } from './notice'
import { log } from './debug-log'

export const AUTHOR_PROMPT_MESSAGE =
  'Comments will be unattributed. Set an author name in Settings \u2192 Markdown Comments.'

/**
 * Ask once, the first time a comment is created with no author name configured.
 *
 * Gated on an empty name *and* an unseen prompt. Gating on the empty name alone would
 * re-ask on every comment, which nags anyone who deliberately leaves their comments
 * unattributed, so the prompt is shown a single time and then never again regardless of
 * whether the name is subsequently set.
 *
 * `notify` is injectable so the gate can be tested without a live framework Notice.
 *
 * @returns whether the prompt was shown, which is what callers and tests assert on.
 */
export function maybePromptForAuthorName(
  settings: PluginSettingsLike,
  notify: (msg: string) => void = showShortNotice,
): boolean {
  const name = (settings.get('authorName') as string) || ''
  if (name) return false
  if (settings.get('authorNamePromptSeen')) return false

  // Recorded before notifying, so a throwing notifier cannot cause a repeat prompt.
  settings.set('authorNamePromptSeen', true)
  notify(AUTHOR_PROMPT_MESSAGE)
  return true
}

/**
 * Run the gate from the popover's author callback, which runs synchronously inside comment
 * creation, so a throwing Notice must not escape it. The seen flag is recorded before
 * notifying, so a failure costs one missed notice and leaves nothing to retry.
 *
 * @returns what the gate returns, or false if the gate failed. It never throws.
 */
export function promptForAuthorNameSafely(
  settings: PluginSettingsLike,
  notify?: (msg: string) => void,
): boolean {
  try {
    return maybePromptForAuthorName(settings, notify)
  } catch (e) {
    log(`author-prompt: prompt failed, comment creation continues: ${e instanceof Error ? e.message : String(e)}`)
    return false
  }
}
