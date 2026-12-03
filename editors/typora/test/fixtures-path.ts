// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { dirname, join, resolve } from 'path'
import { existsSync } from 'fs'

/**
 * Resolve the path to the shared conformance fixtures in `spec/conformance/fixtures`.
 *
 * The fixtures are the canonical corpus that every implementation of the format
 * validates against, so they live at the repository root rather than inside any one
 * package. The directory is found by walking up from the current working directory,
 * which keeps this helper working whether the test runner is invoked from the package
 * or from the repository root.
 */
export function getFixturesDir(): string {
  const relative = join('spec', 'conformance', 'fixtures')

  let dir = process.cwd()
  for (;;) {
    const candidate = join(dir, relative)
    if (existsSync(candidate)) return candidate

    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }

  throw new Error(
    `Cannot find conformance fixtures. Expected to find ${relative} ` +
      `in ${process.cwd()} or one of its parent directories.`,
  )
}

/** Resolve a single fixture file by its path relative to the fixtures directory. */
export function fixturePath(...segments: string[]): string {
  return resolve(getFixturesDir(), ...segments)
}
