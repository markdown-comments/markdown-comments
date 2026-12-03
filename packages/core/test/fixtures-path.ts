// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'

/**
 * Resolve the path to the shared conformance fixtures in `spec/conformance/fixtures`.
 *
 * The fixtures are the canonical corpus that every implementation of the format
 * validates against, so they live at the repository root rather than inside any one
 * package, and this helper finds them by a path relative to this file.
 */
export function getFixturesDir(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  const dir = join(here, '..', '..', '..', 'spec', 'conformance', 'fixtures')
  if (existsSync(dir)) return dir

  throw new Error(`Cannot find conformance fixtures. Expected them at: ${dir}`)
}
