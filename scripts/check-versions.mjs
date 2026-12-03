// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// Check the versions of the Obsidian and Typora plugins.
//
// The Obsidian and Typora plugin registries both match a GitHub release tag against the
// plugin's manifest version, and both accept only a bare x.y.z tag, with no prefix and no
// "v". Both plugins are released from this repository, so they share one tag namespace, and
// neither may use a version that either plugin has been released under. This script compares
// only the two current versions, so it does not catch a version that reuses an older tag.
// Each plugin also keeps its version in two files, and the two have to agree. The VS Code
// extension and the core library use prefixed tags, so they are not checked here.

import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const plainVersion = /^[0-9]+\.[0-9]+\.[0-9]+$/;

const plugins = [
    { name: "Obsidian", manifest: "editors/obsidian/manifest.json", pkg: "editors/obsidian/package.json" },
    { name: "Typora", manifest: "editors/typora/src/manifest.json", pkg: "editors/typora/package.json" },
];

const errors = [];

function readVersion(file) {
    let data;
    try {
        data = JSON.parse(readFileSync(join(root, file), "utf8"));
    } catch (error) {
        errors.push(`${file} cannot be read as JSON: ${error.message}`);
        return undefined;
    }
    if (typeof data?.version !== "string") {
        errors.push(`${file} has no "version" string`);
        return undefined;
    }
    if (!plainVersion.test(data.version)) {
        errors.push(`${file} has version "${data.version}", which is not plain x.y.z`);
    }
    return data.version;
}

for (const plugin of plugins) {
    plugin.version = readVersion(plugin.manifest);
    const packageVersion = readVersion(plugin.pkg);
    if (plugin.version !== undefined && packageVersion !== undefined && plugin.version !== packageVersion) {
        errors.push(
            `${plugin.name}: ${plugin.manifest} says ${plugin.version} but ${plugin.pkg} says ${packageVersion}`,
        );
    }
}

const [obsidian, typora] = plugins;
if (obsidian.version !== undefined && obsidian.version === typora.version) {
    errors.push(
        `${obsidian.manifest} and ${typora.manifest} are both at ${obsidian.version}. ` +
            "The Obsidian and Typora plugins share the bare x.y.z release tag namespace, so one of them needs a version bump.",
    );
}

if (errors.length > 0) {
    console.error("check-versions: failed");
    for (const error of errors) {
        console.error(`  ${error}`);
    }
    process.exitCode = 1;
} else {
    console.log(`check-versions: Obsidian ${obsidian.version} and Typora ${typora.version} are valid and different`);
}
