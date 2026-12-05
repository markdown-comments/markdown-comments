#!/usr/bin/env node
// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// Checks and publishes a release of the Typora plugin for .github/workflows/release-typora.yml.
//
//   typora-release.mjs plan      checks the release before anything is built
//   typora-release.mjs publish   checks it again, drafts the GitHub Release, uploads plugin.zip,
//                                checks the asset and publishes the release
//
// The workflow passes its inputs in VERSION, NOTES and COMMIT, and publish also reads ZIP and
// ZIP_SHA256 from the build job. GitHub Actions sets GITHUB_REPOSITORY, GITHUB_SERVER_URL and
// GITHUB_REF, and gh reads the job's token from GH_TOKEN. Every check reads the live repository,
// so a run started from the Actions tab is checked as fully as any other run.
//
// The plugin framework installs the highest release that carries an asset named plugin.zip, and
// it reads the version from the release's tag. So a Typora release is a bare x.y.z tag on a
// release commit of main, a published release that is not a prerelease, and plugin.zip alone.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, inflateRawSync } from "node:zlib";

// The author and committer of every release pull request's head commit, whose message ends with
// a one-line Tarball-SHA256 trailer. Only maintainers build those commits.
export const RELEASE_AUTHOR = "Markdown Comments Contributors <noreply@markdown-comments.invalid>";
export const TARBALL_TRAILER = /^Tarball-SHA256: ([0-9a-f]{64})$/m;

export const ASSET = "plugin.zip";
export const ZIP_FILES = ["manifest.json", "main.js", "style.css"];
export const WORKFLOW = "release-typora.yml";
// A workflow run's inputs hold at most 65,535 characters together, so the notes get a little less.
export const NOTES_LIMIT = 60 * 1024;
export const INPUTS_LIMIT = 65_535;
export const MANIFEST = "editors/typora/src/manifest.json";
const PACKAGE = "editors/typora/package.json";
const OBSIDIAN = "editors/obsidian/manifest.json";
// The fields of an entry in the framework's community-plugins.json.
const REGISTRY_FIELDS = ["id", "name", "author", "description", "repo", "platforms"];
const PLAIN = /^\d+\.\d+\.\d+$/;
const TIMEOUT_SECONDS = 120;

export const titleFor = (version) => `Typora plugin ${version}`;
export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

export function fail(message) {
    throw new Error(message);
}

// Nothing may prompt, and the caller's GIT_* variables and git config cannot steer git. Every
// call is killed after TIMEOUT_SECONDS, so a host that never answers fails the run.
const childEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_") && key !== "CDPATH"));
Object.assign(childEnv, { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0", GH_PROMPT_DISABLED: "1" });

export function run(command, args, { input, raw = false, allowFailure = false } = {}) {
    const result = spawnSync(command, args, { input, env: childEnv, maxBuffer: 1 << 30, timeout: TIMEOUT_SECONDS * 1000, killSignal: "SIGKILL" });
    const shown = `${command} ${args.join(" ")}`;
    if (result.error?.code === "ETIMEDOUT") fail(`${shown} gave no result within ${TIMEOUT_SECONDS} seconds`);
    if (result.error) fail(`${shown} could not run: ${result.error.message}`);
    if (result.signal) fail(`${shown} was stopped by ${result.signal}`);
    const stderr = result.stderr.toString();
    if (result.status !== 0 && !allowFailure) fail(`${shown} exited with status ${result.status}: ${stderr.trim()}`);
    return { status: result.status, stdout: raw ? result.stdout : result.stdout.toString(), stderr };
}

// A context names the repository and how to reach it:
//   git(args, options)   runs git in a bare clone that holds main and refs/pull/*/head
//   gh(args, options)    runs gh and returns { status, stdout, stderr } without throwing
//   remote               the repository's git URL, for reading its tags
//   repo                 owner/name, for the GitHub API
//   host                 the GitHub host for gh api, or undefined for gh's default
//   step(name)           reports the step that starts
const gitOut = (ctx, args) => ctx.git(args).stdout;

// Calls the GitHub API through gh. A 404 returns null. `body` is sent as JSON, `file` is uploaded
// as a zip, `paginate` joins every page of a list, and `raw` returns the response's bytes.
export function api(ctx, method, path, { body, file, paginate = false, raw = false } = {}) {
    const args = ["api", ...(ctx.host ? ["--hostname", ctx.host] : []), "--method", method];
    if (paginate) args.push("--paginate", "--slurp");
    if (raw) args.push("-H", "Accept: application/octet-stream");
    if (body !== undefined) args.push("--input", "-");
    if (file !== undefined) args.push("-H", "Content-Type: application/zip", "--input", file);
    args.push(path);
    const result = ctx.gh(args, { input: body === undefined ? undefined : JSON.stringify(body), raw });
    if (result.status !== 0) {
        if (/\(HTTP 404\)/.test(result.stderr)) return null;
        fail(`gh api --method ${method} ${path} failed: ${result.stderr.trim()}`);
    }
    if (raw) return result.stdout;
    const parsed = JSON.parse(result.stdout);
    return paginate ? parsed.flat() : parsed;
}

// A bare clone of main with every pull request's head in refs/pull/, as GitHub names them. The
// clone is new, so the fetch needs no forced refspec.
function cloneRemote(url) {
    const dir = mkdtempSync(join(tmpdir(), "typora-release-"));
    process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
    const clone = join(dir, "public.git");
    run("git", ["clone", "--quiet", "--bare", "--no-tags", "--single-branch", "--branch", "main", "--", url, clone]);
    run("git", ["-C", clone, "fetch", "--quiet", "--no-tags", "--", url, "refs/pull/*/head:refs/pull/*/head"]);
    return clone;
}

// A release pull request's head has the release author as its author and its committer, and a
// Tarball-SHA256 trailer. GitHub never rewrites a pull request's head, so a copied trailer in a
// squash message does not make a release. `raw` is the commit as `git cat-file commit` prints it.
export function isReleaseHead(raw) {
    const end = raw.indexOf("\n\n");
    if (end < 0) return false;
    const headers = raw.slice(0, end).split("\n");
    const identity = (field) => headers.find((line) => line.startsWith(`${field} `))?.slice(field.length + 1).replace(/ \d+ [+-]\d{4}$/, "");
    return identity("author") === RELEASE_AUTHOR && identity("committer") === RELEASE_AUTHOR && TARBALL_TRAILER.test(raw.slice(end + 2));
}

// The newest release commit on main's first-parent history: GitHub's squash merge of a release
// pull request #N, with one parent, a subject that ends with "(#N)", and refs/pull/N/head built
// for a release. Only this commit may be tagged, so a run never releases an older or newer one.
export function findReleaseCommit(ctx, main) {
    const heads = new Map(
        gitOut(ctx, ["for-each-ref", "--format=%(refname) %(objectname)", "refs/pull/"])
            .split("\n")
            .filter(Boolean)
            .map((line) => line.split(" ")),
    );
    const log = gitOut(ctx, ["log", "--first-parent", "-z", "--format=%H%n%P%n%s", main]);
    for (const record of log.split("\0").filter(Boolean)) {
        const [commit, parents, subject] = record.split("\n");
        const pr = Number(subject.match(/\(#(\d+)\)$/)?.[1]);
        const head = heads.get(`refs/pull/${pr}/head`);
        if (parents && !parents.includes(" ") && pr > 0 && head && isReleaseHead(gitOut(ctx, ["cat-file", "commit", head]))) {
            return { commit, pr, head, subject };
        }
    }
    fail("main has no release commit, which is the squash merge of a release pull request, so there is nothing to release");
}

// The release commit must hold exactly the files of the pull request's head, which is the
// reviewed release. A squash merge after main moved holds other files too, so it is refused.
// The pull request must be merged into main from a release/ branch of this repository, so a
// fork's head commit that copies the release author is not a release either.
export function checkReleaseCommit(ctx, { commit, pr, head }) {
    const tree = (rev) => gitOut(ctx, ["rev-parse", `${rev}^{tree}`]).trim();
    if (tree(commit) !== tree(head)) {
        fail(
            `the release commit ${commit} does not hold the files of refs/pull/${pr}/head (${head}), because main moved ` +
                `before PR #${pr} was squash-merged. Merge a new release pull request, then run again.`,
        );
    }
    const pull = api(ctx, "GET", `repos/${ctx.repo}/pulls/${pr}`);
    if (!pull) fail(`PR #${pr} does not exist`);
    const problems = [];
    if (!pull.merged_at) problems.push("it is not merged");
    if (pull.base?.ref !== "main") problems.push(`its base is ${pull.base?.ref}, not main`);
    const from = pull.head?.repo?.full_name;
    if (from?.toLowerCase() !== ctx.repo.toLowerCase()) problems.push(`its head is in ${from ?? "a deleted repository"}, not ${ctx.repo}`);
    if (!pull.head?.ref?.startsWith("release/")) problems.push(`its head branch ${pull.head?.ref} is not a release/ branch`);
    if (pull.head?.sha !== head) problems.push(`its head is ${pull.head?.sha}, not ${head}`);
    if (pull.merge_commit_sha !== commit) problems.push(`its merge commit is ${pull.merge_commit_sha}, not ${commit}`);
    if (problems.length > 0) fail(`PR #${pr} is not a release pull request: ${problems.join(", ")}`);
}

// The plugin's version is in two files, which must agree and be plain x.y.z. The tag will be that
// version, so a requested version must equal it. The Obsidian plugin's releases use bare x.y.z
// tags too, so it may not be at the same version.
export function readVersions(ctx, commit, requested) {
    const read = (path) => {
        const result = ctx.git(["cat-file", "blob", `${commit}:${path}`], { allowFailure: true, raw: true });
        if (result.status !== 0) return undefined;
        try {
            return { bytes: result.stdout, json: JSON.parse(result.stdout.toString("utf8")) };
        } catch {
            fail(`${path} at ${commit} is not valid JSON`);
        }
    };
    const manifest = read(MANIFEST) ?? fail(`the release commit ${commit} has no ${MANIFEST}`);
    const pkg = read(PACKAGE) ?? fail(`the release commit ${commit} has no ${PACKAGE}`);
    const version = manifest.json.version;
    if (version !== pkg.json.version) fail(`at the release commit ${commit}, ${MANIFEST} says ${version} but ${PACKAGE} says ${pkg.json.version}`);
    if (!PLAIN.test(version ?? "")) fail(`at the release commit ${commit}, ${MANIFEST} has version "${version}", which is not plain x.y.z`);
    if (requested !== undefined && requested !== version) {
        fail(`the run is for version ${requested}, but ${MANIFEST} at the release commit ${commit} says ${version}`);
    }
    if (read(OBSIDIAN)?.json.version === version) {
        fail(`${OBSIDIAN} is at ${version} too, and the Obsidian and Typora plugins share the bare x.y.z tags, so one of them needs another version`);
    }
    return { version, manifest: manifest.json, manifestBytes: manifest.bytes };
}

// The commit that each of the version's tags names, read from the live repository. A "v" tag
// counts too, because the framework strips a leading "v" from a tag.
export function remoteTags(ctx, version) {
    const names = [version, `v${version}`];
    const lines = gitOut(ctx, ["ls-remote", "--tags", "--", ctx.remote, ...names.map((name) => `refs/tags/${name}`)]);
    const tags = new Map();
    for (const [id, ref] of lines.split("\n").filter(Boolean).map((line) => line.split("\t"))) {
        const name = ref.replace(/^refs\/tags\//, "").replace(/\^\{\}$/, "");
        // An annotated tag is listed twice, and the "^{}" line names its commit.
        if (ref.endsWith("^{}") || !tags.has(name)) tags.set(name, id);
    }
    return tags;
}

export const listReleases = (ctx) => api(ctx, "GET", `repos/${ctx.repo}/releases?per_page=100`, { paginate: true });
export const latestRelease = (ctx) => api(ctx, "GET", `repos/${ctx.repo}/releases/latest`);

// x.y.z with an optional prerelease and an optional leading "v", or null.
export function parseVersion(tag) {
    const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(tag ?? "");
    return match && { core: match.slice(1, 4).map(Number), pre: match[4]?.split(".") ?? null };
}

// Semantic version order, in which 1.0.0-beta.1 sorts below 1.0.0 and above 0.9.9.
export function compareVersions(a, b) {
    for (let i = 0; i < 3; i++) if (a.core[i] !== b.core[i]) return Math.sign(a.core[i] - b.core[i]);
    if (!a.pre || !b.pre) return (a.pre ? -1 : 0) + (b.pre ? 1 : 0);
    for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
        const [x, y] = [a.pre[i], b.pre[i]];
        if (x === undefined || y === undefined) return x === undefined ? -1 : 1;
        if (x === y) continue;
        const [m, n] = [/^\d+$/.test(x), /^\d+$/.test(y)];
        if (m && n) return Math.sign(Number(x) - Number(y));
        if (m || n) return m ? -1 : 1;
        return x < y ? -1 : 1;
    }
    return 0;
}

const carries = (release) => release.assets.some((asset) => asset.name === ASSET);

// A Typora release holds plugin.zip alone, fully uploaded, and with the build's digest when it is
// known. `partial` allows a draft that has no asset yet.
export function checkAssets(release, digest, { partial = false } = {}) {
    const names = release.assets.map((asset) => asset.name);
    if (names.some((name) => name !== ASSET) || names.length > 1) {
        fail(`the release ${release.tag_name} has the assets ${names.join(", ")}, and a Typora release holds ${ASSET} alone`);
    }
    const [asset] = release.assets;
    if (!asset) {
        if (partial) return;
        fail(`the release ${release.tag_name} has no assets, and a Typora release holds ${ASSET}`);
    }
    if (asset.state !== "uploaded") {
        // A failed upload can leave such an asset on the draft, and the run never deletes anything.
        const next = release.draft ? ` Delete ${ASSET} from the draft release ${release.id} on GitHub, then run again.` : "";
        fail(`${ASSET} on the release ${release.tag_name} is not fully uploaded, because its state is ${asset.state}.${next}`);
    }
    if (digest && asset.digest !== `sha256:${digest}`) {
        fail(`${ASSET} on the release ${release.tag_name} has the digest ${asset.digest}, but the built ${ASSET} is sha256:${digest}, so it holds other bytes`);
    }
}

// Decides whether the version can be released on the commit, given the repository's releases,
// its latest release and the version's tags. It returns the state of this version's own release:
// "new" when there is none, "draft" for a draft that an earlier run left, or "published". An own
// release must target the release commit and hold nothing but plugin.zip, and with `digest` its
// asset must have the built zip's bytes. Any other use of the tag refuses the run.
export function assess({ version, commit, releases, latest, tags, digest }) {
    const own = releases.filter((release) => release.tag_name === version);
    if (own.length > 1) fail(`${own.length} releases use the tag ${version}: ${own.map((release) => release.id).join(", ")}`);
    const [release] = own;
    if (tags.has(`v${version}`) || releases.some((other) => other.tag_name === `v${version}`)) {
        fail(`the tag v${version} is already in use, and the plugin framework reads it as version ${version}`);
    }
    const tagged = tags.get(version);
    let state = "new";
    if (!release) {
        if (tagged) fail(`the tag ${version} already exists on ${tagged}, and no GitHub Release uses it, so the version is taken`);
    } else if (release.draft) {
        if (tagged) fail(`the tag ${version} already exists on ${tagged}, beside the draft release ${release.id}`);
        if (release.target_commitish !== commit) fail(`the draft release ${release.id} for ${version} targets ${release.target_commitish}, not the release commit ${commit}`);
        if (release.prerelease) fail(`the draft release ${release.id} for ${version} is a prerelease`);
        state = "draft";
    } else {
        if (tagged !== commit) fail(`the release ${version} is published on ${tagged ?? "a tag that is gone"}, not on the release commit ${commit}`);
        if (release.prerelease) fail(`the release ${version} is published as a prerelease`);
        state = "published";
    }
    if (release) checkAssets(release, digest, { partial: state === "draft" });

    // The framework installs the highest release that carries plugin.zip, whatever its prerelease
    // flag, so a new version must be higher than every such release.
    let highest = null;
    for (const other of releases.filter((other) => other !== release && carries(other))) {
        const parsed = parseVersion(other.tag_name);
        if (!parsed) fail(`the release ${other.tag_name} carries ${ASSET}, but its tag is not a version, and only Typora releases may carry ${ASSET}`);
        if (!highest || compareVersions(parsed, highest.parsed) > 0) highest = { release: other, parsed };
    }
    if (highest && compareVersions(parseVersion(version), highest.parsed) <= 0) {
        fail(`${version} is not higher than ${highest.release.tag_name}, the highest release that carries ${ASSET}, which the plugin framework would keep installing`);
    }
    // Another plugin's release marked latest points to a mistake in how it was released, so it is
    // reported rather than taken over.
    if (latest && latest.id !== release?.id && !carries(latest)) {
        fail(
            `the release ${latest.tag_name} is marked latest, and it is not a Typora release, because it does not carry ${ASSET}. ` +
                "Only a Typora release may be latest, so correct its latest setting on GitHub, then run again.",
        );
    }
    return { state, release: release ?? null, highest: highest?.release ?? null, latest };
}

export function registryEntry(manifest) {
    return Object.fromEntries(REGISTRY_FIELDS.map((field) => [field, manifest[field]]));
}

// Finds the release commit and checks it, the version and every use of its tag. `version` and
// `commit` are what the run was started for, and either may be left out. `digest` is the built
// zip's SHA-256, once there is one.
export function planRelease(ctx, { main, version, commit, digest }) {
    ctx.step("find the release commit");
    const release = findReleaseCommit(ctx, main);
    if (commit !== undefined && commit !== release.commit) {
        fail(`the run is for commit ${commit}, but the newest release commit on main is ${release.commit}, from PR #${release.pr}`);
    }
    checkReleaseCommit(ctx, release);
    ctx.step("check the version");
    const versions = readVersions(ctx, release.commit, version);
    ctx.step("check the tags and the releases");
    const tags = remoteTags(ctx, versions.version);
    const releases = listReleases(ctx);
    const latest = latestRelease(ctx);
    const assessment = assess({ version: versions.version, commit: release.commit, releases, latest, tags, digest });
    return { main, release, ...versions, title: titleFor(versions.version), assessment, entry: registryEntry(versions.manifest) };
}

export function formatPlan(plan, notes) {
    const { release, version, assessment } = plan;
    const own = assessment.release;
    const states = {
        new: "no release uses the tag yet",
        draft: `the draft release ${own?.id} that an earlier run left`,
        published: `already published as release ${own?.id}`,
    };
    return [
        `main:            ${plan.main}`,
        `release commit:  ${release.commit}, the squash merge of PR #${release.pr}, ${release.subject}`,
        `                 It holds the files of refs/pull/${release.pr}/head (${release.head}).`,
        `version:         ${version}, from ${MANIFEST} and ${PACKAGE}`,
        `tag:             ${version}, created on the release commit when the release is published`,
        `release:         ${plan.title}, ${states[assessment.state]}`,
        `                 published with make_latest "true" and prerelease false`,
        `asset:           ${ASSET} alone, holding ${ZIP_FILES.join(", ")}`,
        `highest zip:     ${assessment.highest ? `${assessment.highest.tag_name}, the highest release that carries ${ASSET}` : `no release carries ${ASSET} yet`}`,
        `latest release:  ${assessment.latest ? `${assessment.latest.tag_name}${carries(assessment.latest) ? `, which carries ${ASSET}` : ""}` : "none"}`,
        "notes:",
        ...notes.split("\n").map((line) => `    ${line}`),
    ].join("\n");
}

// The zip's entries as { name, data }, read from its central directory. Entries are stored or
// deflated, and nothing else is accepted.
export function readZip(bytes) {
    let end = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
        if (bytes.readUInt32LE(i) === 0x06054b50) {
            end = i;
            break;
        }
    }
    if (end < 0) fail(`${ASSET} is not a zip file`);
    const count = bytes.readUInt16LE(end + 10);
    let offset = bytes.readUInt32LE(end + 16);
    const entries = [];
    for (let i = 0; i < count; i++) {
        if (bytes.readUInt32LE(offset) !== 0x02014b50) fail(`${ASSET} has a damaged central directory`);
        const [flags, method] = [bytes.readUInt16LE(offset + 8), bytes.readUInt16LE(offset + 10)];
        const [crc, size, length] = [bytes.readUInt32LE(offset + 16), bytes.readUInt32LE(offset + 20), bytes.readUInt32LE(offset + 24)];
        const [nameLength, extraLength, commentLength] = [28, 30, 32].map((at) => bytes.readUInt16LE(offset + at));
        const local = bytes.readUInt32LE(offset + 42);
        const name = bytes.subarray(offset + 46, offset + 46 + nameLength).toString("utf8");
        offset += 46 + nameLength + extraLength + commentLength;
        if (flags & 1) fail(`${ASSET} holds the encrypted entry ${name}`);
        if (bytes.readUInt32LE(local) !== 0x04034b50) fail(`${ASSET} has a damaged entry ${name}`);
        const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
        const stored = bytes.subarray(start, start + size);
        const data = method === 0 ? stored : method === 8 ? inflateRawSync(stored) : fail(`${ASSET} compresses ${name} with method ${method}`);
        if (data.length !== length || crc32(data) !== crc) fail(`${ASSET} has a damaged entry ${name}`);
        entries.push({ name, data });
    }
    return entries;
}

// The zip holds exactly the plugin's three files at its root, and its manifest.json is the
// release commit's, so the version inside it is the tag.
export function checkZip(bytes, manifestBytes, version) {
    const entries = readZip(bytes);
    const names = entries.map((entry) => entry.name);
    if ([...names].sort().join("\n") !== [...ZIP_FILES].sort().join("\n")) {
        fail(`${ASSET} holds ${names.join(", ") || "nothing"}, and it must hold exactly ${ZIP_FILES.join(", ")} at its root`);
    }
    const manifest = entries.find((entry) => entry.name === "manifest.json").data;
    if (!manifest.equals(manifestBytes)) fail(`the manifest.json in ${ASSET} is not ${MANIFEST} of the release commit`);
    if (JSON.parse(manifest.toString("utf8")).version !== version) fail(`the manifest.json in ${ASSET} is not at version ${version}`);
}

// The notes become the release's body. Windows line endings become "\n", and blank lines around
// the text are dropped.
export function checkNotes(text) {
    if (text === undefined) fail("the notes input is missing");
    const size = Buffer.byteLength(text);
    if (size > NOTES_LIMIT) fail(`the notes are ${size} bytes long, and the limit is ${NOTES_LIMIT} bytes`);
    if (text.includes("\0")) fail("the notes hold a NUL character");
    const notes = text.replace(/\r\n/g, "\n").trim();
    if (notes === "") fail("the notes input is empty");
    return notes;
}

// Checks the published release as anyone can see it: its asset list, the tag's commit and the
// release that releases/latest returns.
export function readBack(ctx, { id, version, commit, digest }) {
    const release = api(ctx, "GET", `repos/${ctx.repo}/releases/${id}`);
    if (!release || release.draft || release.prerelease || release.tag_name !== version) {
        fail(`release ${id} is not a published release of ${version}`);
    }
    checkAssets(release, digest);
    const tagged = remoteTags(ctx, version).get(version);
    if (tagged !== commit) fail(`the tag ${version} is on ${tagged ?? "nothing"}, not on the release commit ${commit}`);
    const latest = latestRelease(ctx);
    if (latest?.id !== id) fail(`releases/latest returns ${latest?.tag_name ?? "nothing"}, not ${version}`);
    return release;
}

// The writes that publishRelease makes for the plan and the notes, in order, each as [kind, text].
// Nothing is written when the release is published with this text and is latest already.
export function workflowWrites(plan, notes) {
    const { version, title, assessment } = plan;
    const own = assessment.release;
    const writes = [];
    if (!own) writes.push(["create", `create a draft release of ${version} titled "${title}" on the release commit ${plan.release.commit}, with the notes above`]);
    else if (own.name !== title || own.body !== notes) writes.push(["text", `replace the title and the notes of release ${own.id}`]);
    if (!own || !carries(own)) writes.push(["upload", `upload ${ASSET} to the draft`]);
    // Publishing creates the tag on the release's target commit.
    if (!own || own.draft) writes.push(["publish", `publish the release with make_latest "true" and prerelease false, which creates the tag ${version} on the release commit`]);
    else if (assessment.latest?.id !== own.id) writes.push(["latest", `mark release ${own.id} latest`]);
    return writes;
}

// The writes, each made only when the repository does not hold it yet, so a rerun after a partial
// failure finishes the same release. A published release keeps its tag and its asset, and only
// its title and notes can change.
export function publishRelease(ctx, plan, { notes, digest, zip }) {
    const { version, title } = plan;
    const commit = plan.release.commit;
    const path = `repos/${ctx.repo}/releases`;
    const writes = new Map(workflowWrites(plan, notes));
    let release = plan.assessment.release;
    if (writes.has("create")) {
        ctx.step(writes.get("create"));
        const body = { tag_name: version, target_commitish: commit, name: title, body: notes, draft: true, prerelease: false };
        release = api(ctx, "POST", path, { body });
    } else if (writes.has("text")) {
        ctx.step(writes.get("text"));
        release = api(ctx, "PATCH", `${path}/${release.id}`, { body: { name: title, body: notes } });
    }
    if (writes.has("upload")) {
        ctx.step(writes.get("upload"));
        api(ctx, "POST", `${release.upload_url.replace(/\{.*\}$/, "")}?name=${ASSET}`, { file: zip });
    }
    ctx.step(`check the assets of release ${release.id}`);
    release = api(ctx, "GET", `${path}/${release.id}`);
    checkAssets(release, digest);
    if (writes.has("publish")) {
        ctx.step(writes.get("publish"));
        api(ctx, "PATCH", `${path}/${release.id}`, { body: { draft: false, prerelease: false, make_latest: "true" } });
    } else if (writes.has("latest")) {
        ctx.step(writes.get("latest"));
        api(ctx, "PATCH", `${path}/${release.id}`, { body: { make_latest: "true" } });
    }
    ctx.step("read the release back");
    return readBack(ctx, { id: release.id, version, commit, digest });
}

function step(name) {
    console.log(`==> ${name}`);
}

async function main(command) {
    if (command !== "plan" && command !== "publish") fail("usage: typora-release.mjs plan|publish");
    const { GITHUB_REPOSITORY: repo, GITHUB_SERVER_URL: server = "https://github.com", GITHUB_REF: ref } = process.env;
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? "")) fail("GITHUB_REPOSITORY must name the repository as owner/name");
    if (!URL.canParse(server)) fail(`GITHUB_SERVER_URL "${server}" is not a URL`);
    // Only main's copy of the workflow and of this script may release.
    if (ref !== "refs/heads/main") fail(`the run was started from ${ref ?? "no ref"}, and a release must be started from main`);
    const version = process.env.VERSION ?? "";
    if (!PLAIN.test(version)) fail(`the version input "${version}" is not plain x.y.z, such as 1.2.3`);
    const notes = checkNotes(process.env.NOTES);
    const commit = process.env.COMMIT || undefined;
    if (commit !== undefined && !/^[0-9a-f]{40}$/.test(commit)) fail(`the commit input "${commit}" is not a full commit id`);

    step("clone main and the pull request heads");
    const remote = `${server}/${repo}.git`;
    const clone = cloneRemote(remote);
    const ctx = {
        git: (args, options) => run("git", ["-C", clone, ...args], options),
        gh: (args, options) => run("gh", args, { ...options, allowFailure: true }),
        remote,
        repo,
        // gh api goes to the host that git reads, whatever GH_HOST says. A file:// server has no
        // host, so gh keeps its default.
        host: new URL(server).host || undefined,
        step,
    };
    const main = gitOut(ctx, ["rev-parse", "refs/heads/main"]).trim();

    if (command === "plan") {
        const plan = planRelease(ctx, { main, version, commit });
        console.log(formatPlan(plan, notes));
        // GitHub lists draft releases only to a token that can push, so this job can't see a draft
        // that an earlier run left. The release job's token can, and it checks the drafts again.
        console.log("\nThis job's token can't list draft releases, so the release job checks them before it writes.");
        if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `commit=${plan.release.commit}\n`);
        return;
    }
    const { ZIP: zip, ZIP_SHA256: built } = process.env;
    step(`check ${ASSET}`);
    if (!zip || !/^[0-9a-f]{64}$/.test(built ?? "")) fail("publish needs ZIP and ZIP_SHA256 from the build job");
    const bytes = readFileSync(zip);
    const digest = sha256(bytes);
    if (digest !== built) fail(`${zip} has the SHA-256 ${digest}, but the build job reported ${built}`);
    const plan = planRelease(ctx, { main, version, commit, digest });
    checkZip(bytes, plan.manifestBytes, plan.version);
    console.log(formatPlan(plan, notes));
    const release = publishRelease(ctx, plan, { notes, digest, zip });
    console.log(`\nPublished ${release.html_url ?? `release ${release.id}`} with ${ASSET} sha256:${digest}`);
}

// The script runs its command only when it is run, not when another module imports it.
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
    try {
        await main(process.argv[2]);
    } catch (error) {
        console.error(process.env.GITHUB_ACTIONS === "true" ? `::error::${error.message}` : `typora-release: ${error.message}`);
        process.exitCode = 1;
    }
}
