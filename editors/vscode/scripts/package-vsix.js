#!/usr/bin/env node
// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// Package the extension as a .vsix using the vsce CLI.
//
// The extension bundles its dependencies at build time, so --no-dependencies is
// correct here: esbuild has already inlined everything the extension needs, and
// asking vsce to walk node_modules would only bloat the artifact.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const out = path.join(root, 'dist', `${pkg.name}-${pkg.version}.vsix`);

fs.mkdirSync(path.dirname(out), { recursive: true });

const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
execFileSync(npx, ['@vscode/vsce', 'package', '--no-dependencies', '--out', out], {
  cwd: root,
  stdio: 'inherit',
});

console.log(`Packaged ${path.relative(root, out)}`);
