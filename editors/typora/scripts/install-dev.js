#!/usr/bin/env node
// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// Install the built plugin into the test vault, for development.
//
// The community plugin framework loads manifests from the global plugins directory first
// and the vault's own directory second, so a plugin with the same id in the vault
// overrides a globally installed copy. That makes the test vault the right place to try a
// dev build: no need to touch, or remove, whatever is installed globally.
//
// The framework treats a folder as using vault settings when it contains `.typora`, and
// resolves vault plugins to `<vault>/.typora/plugins/<id>/`.
//
// Open `editors/typora/test/vault` in Typora to load what this installs.

import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const built = join(root, 'plugin')
const manifestPath = join(built, 'manifest.json')

if (!existsSync(manifestPath)) {
  console.error('No build found. Run `pnpm build` first.')
  process.exit(1)
}

const { id } = JSON.parse(readFileSync(manifestPath, 'utf8'))
const dest = join(root, 'test', 'vault', '.typora', 'plugins', id)

mkdirSync(dest, { recursive: true })
for (const file of ['main.js', 'style.css', 'manifest.json']) {
  copyFileSync(join(built, file), join(dest, file))
}

console.log(`Installed ${id} to ${relative(root, dest)}`)
console.log('Open editors/typora/test/vault in Typora to load it.')
