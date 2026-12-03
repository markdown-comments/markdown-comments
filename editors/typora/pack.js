// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
// Includes code that is Copyright (c) 2023 plylrnsdy. Licensed under the MIT License.

import * as fs from 'node:fs'
import archiver from 'archiver'

const output = fs.createWriteStream('plugin.zip')
const archive = archiver('zip', {
  zlib: { level: 9 }
})
  .on('error', (err) => {
    throw err
  })

archive.pipe(output)

archive
  .directory('plugin', false)

archive.finalize()