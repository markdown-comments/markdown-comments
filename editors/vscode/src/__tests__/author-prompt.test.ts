// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi } from 'vitest'
import {
  maybePromptForAuthorName,
  promptForAuthorNameSafely,
  AUTHOR_PROMPT_MESSAGE,
  AUTHOR_PROMPT_SEEN_KEY,
  type PromptSeenStore,
} from '../author-prompt'

/** In-memory stand-in for `context.globalState`, matching the Memento shape. */
function makeStore(initial: Record<string, boolean> = {}): PromptSeenStore & {
  data: Record<string, boolean>
} {
  const data: Record<string, boolean> = { ...initial }
  return {
    data,
    get: (key: string) => data[key],
    update: async (key: string, value: boolean) => { data[key] = value },
  }
}

describe('maybePromptForAuthorName', () => {
  it('prompts when no author name is set and the prompt has not been seen', async () => {
    const store = makeStore()
    const notify = vi.fn().mockResolvedValue(undefined)

    await expect(maybePromptForAuthorName('', store, notify)).resolves.toBe(true)
    expect(notify).toHaveBeenCalledWith(AUTHOR_PROMPT_MESSAGE)
  })

  it('records the seen flag in the store, so it cannot fire twice', async () => {
    const store = makeStore()
    const notify = vi.fn().mockResolvedValue(undefined)

    await maybePromptForAuthorName('', store, notify)
    expect(store.data[AUTHOR_PROMPT_SEEN_KEY]).toBe(true)

    await expect(maybePromptForAuthorName('', store, notify)).resolves.toBe(false)
    expect(notify).toHaveBeenCalledTimes(1)
  })

  it('does not prompt when an author name is already set', async () => {
    const store = makeStore()
    const notify = vi.fn().mockResolvedValue(undefined)

    await expect(maybePromptForAuthorName('Ada', store, notify)).resolves.toBe(false)
    expect(notify).not.toHaveBeenCalled()
    expect(store.data[AUTHOR_PROMPT_SEEN_KEY]).toBeUndefined()
  })

  it('does not prompt when the prompt was already seen, even with no name set', async () => {
    // This is the case the second condition exists for: someone who deliberately leaves
    // comments unattributed must not be asked again on every comment.
    const store = makeStore({ [AUTHOR_PROMPT_SEEN_KEY]: true })
    const notify = vi.fn().mockResolvedValue(undefined)

    await expect(maybePromptForAuthorName('', store, notify)).resolves.toBe(false)
    expect(notify).not.toHaveBeenCalled()
  })

  it('records the flag before notifying, so a throwing notifier cannot cause a repeat', async () => {
    const store = makeStore()
    const throwing = vi.fn().mockRejectedValue(new Error('message channel closed'))

    await expect(maybePromptForAuthorName('', store, throwing)).rejects.toThrow(
      'message channel closed',
    )
    expect(store.data[AUTHOR_PROMPT_SEEN_KEY]).toBe(true)

    await expect(
      maybePromptForAuthorName('', store, vi.fn().mockResolvedValue(undefined)),
    ).resolves.toBe(false)
  })
})

describe('promptForAuthorNameSafely', () => {
  it('resolves to false and logs when the notifier rejects', async () => {
    const store = makeStore()
    const log = vi.fn()
    const rejecting = vi.fn().mockRejectedValue(new Error('message channel closed'))

    await expect(promptForAuthorNameSafely('', store, rejecting, log)).resolves.toBe(false)
    expect(log).toHaveBeenCalledWith(expect.stringContaining('message channel closed'))
  })

  it('still records the seen flag when the notifier rejects', async () => {
    const store = makeStore()
    const rejecting = vi.fn().mockRejectedValue(new Error('message channel closed'))

    await promptForAuthorNameSafely('', store, rejecting, vi.fn())
    expect(store.data[AUTHOR_PROMPT_SEEN_KEY]).toBe(true)

    const notify = vi.fn().mockResolvedValue(undefined)
    await expect(promptForAuthorNameSafely('', store, notify, vi.fn())).resolves.toBe(false)
    expect(notify).not.toHaveBeenCalled()
  })

  it('resolves to false and logs when the store update rejects', async () => {
    const store: PromptSeenStore = {
      get: () => undefined,
      update: () => Promise.reject(new Error('storage unavailable')),
    }
    const log = vi.fn()
    const notify = vi.fn().mockResolvedValue(undefined)

    await expect(promptForAuthorNameSafely('', store, notify, log)).resolves.toBe(false)
    expect(log).toHaveBeenCalledWith(expect.stringContaining('storage unavailable'))
    expect(notify).not.toHaveBeenCalled()
  })

  it('returns what the gate returns when nothing fails', async () => {
    const log = vi.fn()
    const notify = vi.fn().mockResolvedValue(undefined)

    await expect(promptForAuthorNameSafely('', makeStore(), notify, log)).resolves.toBe(true)
    expect(notify).toHaveBeenCalledWith(AUTHOR_PROMPT_MESSAGE)
    await expect(promptForAuthorNameSafely('Ada', makeStore(), notify, log)).resolves.toBe(false)
    expect(log).not.toHaveBeenCalled()
  })
})
