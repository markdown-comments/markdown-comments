// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  // The package declares "type": "module", so .js is already ESM and the .mjs
  // extension would be redundant. Keeping .js also means the exports map can name
  // the same paths a plain tsc build would produce.
  fixedExtension: false,
  dts: true,
  sourcemap: true,
  clean: true,
  target: 'node22',
})
