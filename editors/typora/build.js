// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
// Includes code that is Copyright (c) 2023 plylrnsdy. Licensed under the MIT License.

import * as esbuild from 'esbuild'
import typoraPlugin, { installDevPlugin, closeTypora } from '@typora-community-plugin/esbuild-plugin-typora'
import { sassPlugin } from 'esbuild-sass-plugin'
import * as fs from 'node:fs/promises'

await fs.rm('./dist', { recursive: true, force: true })

// Stamp dev version with timestamp so we can confirm reloads
const manifestPath = 'src/manifest.json'
const originalManifest = await fs.readFile(manifestPath, 'utf8')
const manifest = JSON.parse(originalManifest)
const ts = new Date().toISOString().slice(11, 19).replace(/:/g, '')
manifest.version = manifest.version.replace(/-dev\..+$/, '') + `-dev.${ts}`
await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n')

try {

await esbuild.build({
  entryPoints: ['src/main.ts'],
  outdir: 'dist',
  format: 'esm',
  bundle: true,
  sourcemap: true,
  plugins: [
    typoraPlugin({ mode: 'development' }),
    sassPlugin(),
  ],
})

await installDevPlugin()

} finally {
  // Restore original manifest so dev timestamps don't leak into commits
  await fs.writeFile(manifestPath, originalManifest)
}

import { exec } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const testFile = join(__dirname, '../../test/vault/comments-test.md')
exec(`killall Typora; sleep 2; open -a Typora "${testFile}"`)
