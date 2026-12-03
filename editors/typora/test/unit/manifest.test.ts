// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment node

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

function readJson(relativePath: string): Record<string, unknown> {
  return JSON.parse(readFileSync(resolve(PACKAGE_ROOT, relativePath), 'utf8'))
}

describe('src/manifest.json', () => {
  const manifest = readJson('src/manifest.json')
  const pkg = readJson('package.json')

  it('has the same version as package.json', () => {
    expect(manifest.version).toBe(pkg.version)
  })

  // The fields that the framework's PluginManifest type declares as required.
  it.each([
    'id',
    'name',
    'description',
    'author',
    'authorUrl',
    'repo',
    'version',
    'minAppVersion',
    'minCoreVersion',
    'platforms',
  ])('has the %s field', field => {
    expect(manifest[field]).toBeTruthy()
  })

  // The framework installs and updates a plugin from the repo in the plugin's
  // community registry entry, not from this field. The manifest's repo only feeds
  // the Repository link in the plugin manager. In the framework's source,
  // typora-community-plugin/typora-community-plugin at tag 2.10.92, see
  // packages/core/src/plugin/plugin-marketplace.ts:57 and :175 for the registry
  // repo, and packages/core/src/ui/settings/tabs/plugin-manager-setting-tab.ts:138
  // for the link.
  it('names the GitHub repository from package.json as its repo', () => {
    const { url } = pkg.repository as { url: string }
    const match = /github\.com\/([^/]+\/[^/]+?)(?:\.git)?$/.exec(url)
    expect(match?.[1]).toBe(manifest.repo)
  })
})
