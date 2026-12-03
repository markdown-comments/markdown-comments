// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// npm packs only files inside the package directory, so the published package
// carries its own copies of the repository's LICENSE and NOTICE.
const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const REPO_ROOT = join(PACKAGE_ROOT, '..', '..')

describe.each(['LICENSE', 'NOTICE'])('%s', file => {
  it('is identical to the copy at the repository root', () => {
    const packaged = readFileSync(join(PACKAGE_ROOT, file), 'utf8')
    const root = readFileSync(join(REPO_ROOT, file), 'utf8')
    expect(packaged).toBe(root)
  })

  it('is listed in package.json files', () => {
    const pkg = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8'))
    expect(pkg.files).toContain(file)
  })
})
