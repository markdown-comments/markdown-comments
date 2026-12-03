// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// Sync the version in manifest.json from package.json.
//
// Obsidian reads the version from manifest.json, and the community catalog requires it
// to match the tag of the GitHub release that carries the plugin. Keeping package.json
// as the single source avoids the two drifting apart.

import { readFileSync, writeFileSync } from "fs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));

const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
if (manifest.version !== version) {
    manifest.version = version;
    writeFileSync("manifest.json", JSON.stringify(manifest, null, "\t") + "\n");
    console.log(`manifest.json version set to ${version}`);
}
