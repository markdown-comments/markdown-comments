// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// Assemble the Obsidian release artifacts.
//
// Obsidian loads a plugin from three loose files, so those are what the community
// catalog expects to find attached to a GitHub release. The zip is produced as well
// for anyone installing by hand into a vault.

import { cpSync, mkdirSync, rmSync } from "fs";
import { pack } from "npm-build-zip";

const stage = "dist/markdown-comments";
const files = ["main.js", "manifest.json", "styles.css"];

rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
mkdirSync("build", { recursive: true });

for (const file of files) {
    cpSync(file, `${stage}/${file}`);
}

await pack({
    source: "dist",
    destination: "build",
    info: false,
    verbose: false,
    name: "plugin",
    includes: "",
    name_only: true,
});

console.log(`Release artifacts in build/, staged from ${stage}`);
