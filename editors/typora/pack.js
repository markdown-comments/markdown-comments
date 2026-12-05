// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
// Includes code that is Copyright (c) 2023 plylrnsdy. Licensed under the MIT License.

import * as fs from 'node:fs'
import archiver from 'archiver'

// The plugin framework installs a plugin from a zip that holds these files at its root, with
// no wrapping folder. The build copies exactly these into plugin/, so anything else there is
// left over from an earlier build and must not ship.
const FILES = ['manifest.json', 'main.js', 'style.css']

const found = fs.existsSync('plugin') ? fs.readdirSync('plugin').sort() : []
const expected = [...FILES].sort()
const regular = found.every((name) => fs.lstatSync(`plugin/${name}`).isFile())
if (found.join('\n') !== expected.join('\n') || !regular) {
  console.error(
    `pack: plugin/ holds ${found.join(', ') || 'nothing'}, but plugin.zip must hold exactly ` +
      `${FILES.join(', ')}. Remove plugin/ if it exists and run the build again.`,
  )
  process.exit(1)
}

// Two builds of one commit must give the same bytes, so that a rerun or a reviewer can compare
// the zip's SHA-256 with the release asset's digest. Every entry therefore gets the same date
// and mode, and the files go in a fixed order, rather than each file's own time and mode in
// the order its stat call returns. The entries are stored, not deflated, because deflate
// output differs between zlib builds, such as the one in Node's official binaries and the
// system zlib on macOS.
const DATE = new Date('1980-01-01T00:00:00Z')

const output = fs.createWriteStream('plugin.zip')
const archive = archiver('zip', {
  store: true,
  // The entry dates are written from their UTC fields, so the time zone cannot change them.
  forceLocalTime: false,
})
  .on('error', (err) => {
    throw err
  })

archive.pipe(output)

// Each file is added as a buffer under its bare name, which keeps the order and puts it at the
// zip's root.
for (const name of FILES) {
  archive.append(fs.readFileSync(`plugin/${name}`), { name, date: DATE, mode: 0o644 })
}

archive.finalize()
