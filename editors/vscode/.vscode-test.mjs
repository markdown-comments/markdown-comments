// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig } from '@vscode/test-cli'

// The suite runs once against the oldest VS Code that engines.vscode accepts and once
// against the latest stable release. Pass --label to run only one of them.
const versions = [
  { label: 'minimum', version: '1.123.0' },
  { label: 'stable', version: 'stable' },
]

export default defineConfig({
  tests: versions.map(({ label, version }) => ({
    label,
    version,
    files: 'out/test/integration/**/*.test.js',
    workspaceFolder: './test/fixtures',
    // VS Code puts its IPC socket in the user data directory, and macOS refuses socket
    // paths longer than 103 characters. The default directory under .vscode-test is
    // too long in a deeply nested checkout, so each configuration uses a short one.
    launchArgs: ['--disable-extensions', `--user-data-dir=${join(tmpdir(), `mdc-vscode-test-${label}`)}`],
    mocha: {
      timeout: 10000,
    },
  })),
  coverage: {
    include: ['out/extension.js', 'out/editor/**/*.js', 'out/target-builder.js', 'out/block-boundary.js'],
    exclude: ['out/test/**'],
    reporter: ['text'],
  },
})
