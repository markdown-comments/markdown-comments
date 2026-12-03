// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi } from 'vitest'
import {
  maybePromptForAuthorName,
  promptForAuthorNameSafely,
  AUTHOR_PROMPT_MESSAGE,
} from '../../src/author-prompt'
import { getEntries } from '../../src/debug-log'
import type { PluginSettingsLike } from '../../src/types'

/** Minimal in-memory stand-in for the framework's settings store. */
function makeSettings(initial: Record<string, unknown> = {}): PluginSettingsLike & {
  data: Record<string, unknown>
} {
  const data: Record<string, unknown> = { authorName: '', authorNamePromptSeen: false, ...initial }
  return {
    data,
    get: (key: string) => data[key],
    set: (key: string, value: unknown) => { data[key] = value },
    onChange: () => {},
  }
}

describe('maybePromptForAuthorName', () => {
  it('prompts when no author name is set and the prompt has not been seen', () => {
    const settings = makeSettings()
    const notify = vi.fn()

    expect(maybePromptForAuthorName(settings, notify)).toBe(true)
    expect(notify).toHaveBeenCalledWith(AUTHOR_PROMPT_MESSAGE)
  })

  it('records that the prompt was seen, so it cannot fire twice', () => {
    const settings = makeSettings()
    const notify = vi.fn()

    maybePromptForAuthorName(settings, notify)
    expect(settings.data.authorNamePromptSeen).toBe(true)

    expect(maybePromptForAuthorName(settings, notify)).toBe(false)
    expect(notify).toHaveBeenCalledTimes(1)
  })

  it('does not prompt when an author name is already set', () => {
    const settings = makeSettings({ authorName: 'Ada' })
    const notify = vi.fn()

    expect(maybePromptForAuthorName(settings, notify)).toBe(false)
    expect(notify).not.toHaveBeenCalled()
  })

  it('does not prompt when the prompt was already seen, even with no name set', () => {
    // This is the case the second condition exists for: someone who deliberately leaves
    // comments unattributed must not be asked again on every comment.
    const settings = makeSettings({ authorNamePromptSeen: true })
    const notify = vi.fn()

    expect(maybePromptForAuthorName(settings, notify)).toBe(false)
    expect(notify).not.toHaveBeenCalled()
  })

  it('does not prompt when the name was set after the prompt was seen', () => {
    const settings = makeSettings({ authorName: 'Ada', authorNamePromptSeen: true })
    expect(maybePromptForAuthorName(settings, vi.fn())).toBe(false)
  })

  it('treats a whitespace-free empty string as unset, and any name as set', () => {
    expect(maybePromptForAuthorName(makeSettings({ authorName: '' }), vi.fn())).toBe(true)
    expect(maybePromptForAuthorName(makeSettings({ authorName: 'x' }), vi.fn())).toBe(false)
  })

  it('records the flag before notifying, so a throwing notifier cannot cause a repeat', () => {
    const settings = makeSettings()
    const throwing = vi.fn(() => { throw new Error('Notice unavailable') })

    expect(() => maybePromptForAuthorName(settings, throwing)).toThrow('Notice unavailable')
    expect(settings.data.authorNamePromptSeen).toBe(true)
    expect(maybePromptForAuthorName(settings, vi.fn())).toBe(false)
  })
})

describe('promptForAuthorNameSafely', () => {
  it('returns false and logs when the notifier throws', () => {
    const settings = makeSettings()
    const throwing = vi.fn(() => { throw new Error('Notice constructor failed') })

    expect(promptForAuthorNameSafely(settings, throwing)).toBe(false)
    expect(getEntries().some(e => e.includes('author-prompt') && e.includes('Notice constructor failed'))).toBe(true)
  })

  it('still records the seen flag when the notifier throws', () => {
    const settings = makeSettings()
    const throwing = vi.fn(() => { throw new Error('Notice constructor failed') })

    promptForAuthorNameSafely(settings, throwing)
    expect(settings.data.authorNamePromptSeen).toBe(true)

    const notify = vi.fn()
    expect(promptForAuthorNameSafely(settings, notify)).toBe(false)
    expect(notify).not.toHaveBeenCalled()
  })

  it('returns what the gate returns when nothing fails', () => {
    const notify = vi.fn()
    const before = [...getEntries()]

    expect(promptForAuthorNameSafely(makeSettings(), notify)).toBe(true)
    expect(notify).toHaveBeenCalledWith(AUTHOR_PROMPT_MESSAGE)
    expect(promptForAuthorNameSafely(makeSettings({ authorName: 'Ada' }), notify)).toBe(false)
    expect(getEntries()).toEqual(before)
  })
})
