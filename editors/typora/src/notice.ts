// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { log } from './debug-log'

/**
 * Toast helpers built on the community plugin framework's `Notice` class.
 *
 * The framework is reached through a global symbol rather than an import, because it is
 * supplied by the host at runtime. When it is absent, these degrade to a log line rather
 * than throwing, so a missing framework never breaks the caller.
 */

/**
 * Build a styled, link-look button for use inside framework Notices, so that toasts
 * raised from different parts of the plugin stay visually consistent.
 */
export function makeNoticeLinkButton(label: string): HTMLButtonElement {
  const btn = document.createElement('button')
  btn.textContent = label
  btn.style.cssText = 'margin-left:8px;cursor:pointer;background:none;border:none;color:#5B9FE4;text-decoration:underline;font-size:inherit;padding:0'
  btn.onmouseenter = () => { btn.style.color = '#8BBFEF' }
  btn.onmouseleave = () => { btn.style.color = '#5B9FE4' }
  return btn
}

/**
 * Show a simple closeable framework `Notice` if the framework is loaded, and otherwise
 * no-op. Used for short status messages from the settings UI.
 */
export function showShortNotice(msg: string): void {
  const core = (globalThis as any)[Symbol.for('typora-plugin-core@v2')]
  if (!core?.Notice) {
    log(`showShortNotice: Notice unavailable, skipping: ${msg}`)
    return
  }
  const n = new core.Notice(msg, 0)
  n.setCloseable(true)
  n.show()
}
