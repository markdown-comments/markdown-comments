// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Shell access for the Typora host.
 *
 * Typora runs in an Electron/WKWebView context that exposes a command bridge. The
 * community plugin framework wraps that as `Shell`, so it is preferred when present, and
 * the bridge is called directly otherwise.
 */

function getShell(): { run(cmd: string): Promise<string> } | null {
  const core = (globalThis as any)[Symbol.for('typora-plugin-core@v2')]
  return core?.Shell ?? null
}

export function shellRun(cmd: string): Promise<string> {
  const shell = getShell()
  // Wrap command to prevent .bash_profile errors from causing failure
  const wrapped = `(${cmd}) 2>/dev/null`
  if (shell) return shell.run(wrapped)
  // Fallback: call bridge directly (Typora's WKWebView)
  return new Promise((resolve, reject) => {
    const b = (globalThis as any).bridge
    if (!b) return reject(new Error('No bridge available'))
    b.callHandler(
      'controller.runCommand',
      { args: wrapped },
      (result: [boolean, string, string]) => {
        result[0] ? resolve(result[1]) : reject(new Error(result[2]))
      }
    )
  })
}
