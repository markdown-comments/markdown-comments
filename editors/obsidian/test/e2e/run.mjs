#!/usr/bin/env node
// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

/*
 * Layer 2, unattended: runs test/fixtures/dom-check.js inside a throwaway Obsidian.
 *
 *   pnpm e2e                          # uses the main.js from the last build
 *   pnpm e2e --build                  # rebuilds main.js first
 *   pnpm e2e --keep                   # leaves the temp vault and profile behind for inspection
 *
 * Isolation comes from a fresh --user-data-dir, not from editing the global obsidian.json. That
 * directory holds Obsidian's vault registry, localStorage and single-instance lock, so a second
 * profile is a second app: it opens only the temp vault and never touches a running Obsidian or
 * the vaults it knows about. Nothing is written outside the temp directory except test/e2e/results.
 *
 * It talks to the renderer over the Chrome DevTools Protocol with Node's built-in WebSocket, so it
 * needs Node 22+ and no dependencies. Unlike `obsidian eval code=`, there is no payload ceiling.
 *
 * Exit code is 0 only if dom-check.js reports no FAILURES, nothing was inconclusive, and the plugin
 * logged no errors while loading. 1 is a test failure, 2 is the harness failing to run at all.
 */
import { spawn, execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OBSIDIAN = process.env.OBSIDIAN_BIN || "/Applications/Obsidian.app/Contents/MacOS/Obsidian";
const PLUGIN_ID = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8")).id;
const FIXTURE = "table-cases.md";
const RESULTS = path.join(ROOT, "test/e2e/results");
const HARD_TIMEOUT_MS = 90_000;

// Chromium cannot create its own sandbox inside one that already exists, which is the case when
// the runner is itself sandboxed (some terminal hosts and automated shells). The GPU process then
// dies with "GPU process isn't usable" and takes the app with it. These switches are the minimum
// that let it run there; they are only used after a launch has failed that way.
const SANDBOXED_RUNNER_FLAGS = ["--no-sandbox", "--disable-gpu-sandbox", "--in-process-gpu"];

const args = new Set(process.argv.slice(2));
const debug = !!process.env.E2E_DEBUG;
const log = (...m) => console.error("[e2e]", ...m);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Fatal extends Error {}

async function until(what, fn, ms = 30_000, every = 250) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn().catch((e) => {
      if (e instanceof Fatal) throw e;
      if (debug) log(what, "->", e.message);
    });
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(every);
  }
}

function makeSandbox() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mc-e2e-"));
  const profile = path.join(tmp, "profile");
  const vault = path.join(tmp, "vault");
  const plugin = path.join(vault, ".obsidian/plugins", PLUGIN_ID);
  fs.mkdirSync(profile, { recursive: true });
  fs.mkdirSync(plugin, { recursive: true });

  for (const f of ["main.js", "styles.css"]) fs.copyFileSync(path.join(ROOT, f), path.join(plugin, f));
  // A high version so nothing treats this build as older than a released one.
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
  fs.writeFileSync(path.join(plugin, "manifest.json"), JSON.stringify({ ...manifest, version: "999.0.0" }));
  fs.copyFileSync(path.join(ROOT, "test/fixtures", FIXTURE), path.join(vault, FIXTURE));
  fs.writeFileSync(path.join(vault, ".obsidian/app.json"), JSON.stringify({ livePreview: true }));

  // A fresh profile runs the asar bundled with the installer, which can be several releases behind
  // the one the app has auto-updated itself to. Copy the newest update in, read-only, so the test
  // runs the version people actually have. OBSIDIAN_BUNDLED=1 tests the installer's copy instead.
  const real = path.join(os.homedir(), "Library/Application Support/obsidian");
  const updates = fs.existsSync(real) ? fs.readdirSync(real).filter((f) => /^obsidian-[\d.]+\.asar$/.test(f)) : [];
  const newest = updates.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop();
  if (newest && !process.env.OBSIDIAN_BUNDLED) fs.copyFileSync(path.join(real, newest), path.join(profile, newest));

  // The profile's vault registry. Obsidian ignores an entry whose id is not 16 hex characters and
  // shows its vault picker instead; `open: true` is what makes it open this vault at launch.
  fs.writeFileSync(
    path.join(profile, "obsidian.json"),
    JSON.stringify({ vaults: { [crypto.randomBytes(8).toString("hex")]: { path: vault, ts: Date.now(), open: true } } })
  );
  return { tmp, profile, vault };
}

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pending = new Map();
    this.listeners = [];
    this.ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      } else if (msg.method) {
        this.listeners.forEach((l) => l(msg));
      }
    };
    // A renderer that dies never answers. Without this, every call in flight waits for the
    // watchdog instead of failing at once.
    this.ws.onclose = () => {
      for (const { reject } of this.pending.values()) reject(new Fatal("Obsidian closed the DevTools connection"));
      this.pending.clear();
    };
  }
  open() {
    return new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = () => reject(new Error("CDP websocket failed to open"));
    });
  }
  send(method, params = {}) {
    if (this.ws.readyState !== WebSocket.OPEN) return Promise.reject(new Fatal("DevTools connection is closed"));
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  async eval(expression) {
    const r = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

let activeTeardown;
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, async () => { await activeTeardown?.(); process.exit(130); });

// One launch, check and teardown. Resolves to an exit code, or to "sandboxed" when Chromium
// could not start inside the runner's sandbox and a relaunch with SANDBOXED_RUNNER_FLAGS may work.
async function runOnce(flags) {
  const box = makeSandbox();
  log("sandbox", box.tmp, flags.length ? `flags: ${flags.join(" ")}` : "");

  // Port 0 lets Chromium pick a free port and write it to <profile>/DevToolsActivePort, so a
  // parallel run or another debugger on 9222 cannot collide with this one.
  const child = spawn(OBSIDIAN, [`--user-data-dir=${box.profile}`, "--remote-debugging-port=0", ...flags], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let exited = false;
  let stderr = "";
  let cdp;
  child.on("exit", (code, sig) => {
    exited = true;
    if (debug) log("obsidian exited", code, sig);
    cdp?.close();
  });
  child.stderr.on("data", (d) => {
    stderr += d;
    if (debug) log("stderr", String(d).trim().slice(0, 300));
  });
  child.stdout.on("data", (d) => debug && log("stdout", String(d).trim().slice(0, 300)));
  const sandboxBlocked = () => /sandbox initialization failed/.test(stderr);

  // Wait for the process to go before deleting its profile, or Chromium is still writing caches
  // into the directory as it is removed. SIGKILL after 5s, so teardown cannot itself hang.
  const teardown = (activeTeardown = async () => {
    cdp?.close();
    if (!exited) {
      child.kill("SIGTERM");
      const gone = await Promise.race([new Promise((r) => child.once("exit", () => r(true))), sleep(5000)]);
      if (!gone && !exited) child.kill("SIGKILL");
    }
    if (!args.has("--keep")) fs.rmSync(box.tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  const watchdog = setTimeout(async () => {
    log(`hard timeout after ${HARD_TIMEOUT_MS / 1000}s`);
    await teardown();
    process.exit(2);
  }, HARD_TIMEOUT_MS);
  const alive = () => {
    if (exited) throw new Fatal("Obsidian exited");
  };

  try {
    const portFile = path.join(box.profile, "DevToolsActivePort");
    const port = await until("DevToolsActivePort", async () => {
      alive();
      return fs.existsSync(portFile) && fs.readFileSync(portFile, "utf8").split("\n")[0];
    });

    const target = await until("renderer target", async () => {
      alive();
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      return list.find((t) => t.type === "page" && t.url.startsWith("app://"));
    });

    cdp = new Cdp(target.webSocketDebuggerUrl);
    await cdp.open();

    // Keep every console error and uncaught exception, so a plugin that throws while
    // loading fails the run even if the DOM happens to look right.
    const errors = [];
    cdp.listeners.push((m) => {
      if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
        errors.push(m.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
      } else if (m.method === "Runtime.exceptionThrown") {
        errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      }
    });
    await cdp.send("Runtime.enable");

    // The vault picker is a page without `app`. Landing there means the registry in
    // obsidian.json was not accepted, and waiting for a layout would only hit the watchdog.
    await until("workspace layout", async () => {
      alive();
      const s = await cdp.eval(`({ href: location.href, app: !!window.app, ready: !!(window.app && app.workspace && app.workspace.layoutReady) })`);
      if (debug) log("state", JSON.stringify(s));
      if (!s.app && /starter/.test(s.href)) throw new Fatal("vault picker opened instead of the temp vault");
      return s.ready;
    });

    // A new profile starts in Restricted Mode. Turning it off and enabling the plugin through the
    // API replaces the manual Settings steps in TESTING.md.
    const plugin = await cdp.eval(`(async () => {
      document.querySelectorAll(".modal-container .modal-close-button").forEach((b) => b.click());
      await app.plugins.setEnable(true);
      await app.plugins.loadManifests();
      await app.plugins.enablePluginAndSave(${JSON.stringify(PLUGIN_ID)});
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      return p ? p.manifest.version : null;
    })()`);
    if (!plugin) throw new Error(`plugin ${PLUGIN_ID} did not load`);
    log("plugin loaded", plugin);

    // CodeMirror renders only the viewport. A tall emulated window puts the whole fixture in it,
    // which removes the INCONCLUSIVE_offScreen case instead of scrolling around it.
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 6000, deviceScaleFactor: 1, mobile: false });

    // Wait for the vault to index the fixture first: opening an unindexed path is a silent no-op.
    await cdp.eval(`(async () => {
      let f;
      for (let i = 0; i < 40 && !f; i++) {
        f = app.vault.getAbstractFileByPath(${JSON.stringify(FIXTURE)});
        if (!f) await new Promise((r) => setTimeout(r, 100));
      }
      await app.workspace.getLeaf(false).openFile(f, { state: { mode: "source", source: false } });
    })()`);
    await until("fixture rendered", () =>
      cdp.eval(`(() => {
        const l = app.workspace.getLeavesOfType("markdown").find((x) => x.view?.file?.path === ${JSON.stringify(FIXTURE)});
        return !!l && l.view.containerEl.querySelectorAll(".cm-editor [data-comment-ids]").length > 0;
      })()`)
    );
    await sleep(500); // let the last decoration pass settle

    const script = fs.readFileSync(path.join(ROOT, "test/fixtures/dom-check.js"), "utf8");
    const result = JSON.parse(await cdp.eval(script));

    fs.mkdirSync(RESULTS, { recursive: true });
    const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(RESULTS, "latest.png"), Buffer.from(shot.data, "base64"));

    const consoleErrors = errors.filter((e) => e && !/Failed to load resource/.test(e));
    const summary = {
      plugin,
      FAILURES: result.FAILURES,
      INCONCLUSIVE_offScreen: result.INCONCLUSIVE_offScreen,
      SKIPPED_needsShowResolved: result.SKIPPED_needsShowResolved,
      knownGapsStillFailing: result.knownGapsStillFailing,
      knownGapsNowPassing: result.knownGapsNowPassing,
      consoleErrors,
    };
    fs.writeFileSync(path.join(RESULTS, "latest.json"), JSON.stringify({ ...summary, result }, null, 1));

    const ok = !result.error && !result.FAILURES.length && !result.INCONCLUSIVE_offScreen.length && !consoleErrors.length;
    console.log(JSON.stringify({ ok, ...summary }, null, 1));
    if (result.knownGapsNowPassing?.length) log("a known gap now passes: delete its KNOWN_GAPS entry and update EXPECTED");
    log(`results in ${path.relative(ROOT, RESULTS)}/`);
    return ok ? 0 : 1;
  } catch (e) {
    // The DevTools socket usually closes a beat before the process reports its exit.
    if (!exited) await Promise.race([new Promise((r) => child.once("exit", r)), sleep(3000)]);
    if (exited && sandboxBlocked()) return "sandboxed";
    throw e;
  } finally {
    clearTimeout(watchdog);
    await teardown();
  }
}

async function main() {
  if (!fs.existsSync(OBSIDIAN)) throw new Error(`no Obsidian at ${OBSIDIAN}; set OBSIDIAN_BIN`);
  if (args.has("--build")) {
    log("building main.js");
    execFileSync("node", ["esbuild.config.mjs", "production"], { cwd: ROOT, stdio: "inherit" });
  }
  // main.js is build output and is not tracked, so a fresh checkout has none to install.
  if (!fs.existsSync(path.join(ROOT, "main.js"))) throw new Error("no main.js; run `pnpm build` first or pass --build");

  const flags = (process.env.E2E_FLAGS || "").split(/\s+/).filter(Boolean);
  let code = await runOnce(flags);
  if (code === "sandboxed" && !flags.length) {
    log("Chromium could not start its sandbox inside this one; relaunching with", SANDBOXED_RUNNER_FLAGS.join(" "));
    code = await runOnce(SANDBOXED_RUNNER_FLAGS);
  }
  if (code === "sandboxed") throw new Error("Obsidian could not start inside this sandbox");
  return code;
}

main().then(
  (code) => process.exit(code),
  (e) => { log("error:", e.message); process.exit(2); }
);
