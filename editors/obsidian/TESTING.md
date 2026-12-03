# Testing the Obsidian plugin

Most of what this plugin does only exists once Obsidian has rendered a document. Highlights attach
to text that Live Preview may have replaced with a widget, gutter markers come from CodeMirror
hooks, and the tints that decide whether a comment is visible are resolved CSS. `pnpm test`
reaches none of it, so a green unit run does not show that a change works.

Two mechanisms put it out of reach:

- No unit test executes `buildDecorations`, `commentGutter` or `markTableCells`.
  `test/main.test.ts` mocks `./editor-extension` wholesale, and no other suite calls them.
  `columnAt`, `stripBlockquote`, `calculateHideRanges`, `calculateDeleteAtBlockEdge` and
  `commentIdsAtClick` are covered, because they are exported as pure functions.
  `commentIdsAtClick` runs `visibleComments`, so the visibility rule is covered there, but only
  for the click fallback.
- jest resolves `@codemirror/view` to the version in the dev tree, while `esbuild.config.mjs`
  marks it `external` and Obsidian supplies its own copy at runtime. A unit test cannot detect a
  CodeMirror API mismatch.

So testing runs in three layers. Commands below run from `editors/obsidian`. From the repository
root, use `pnpm --filter markdown-comments-obsidian <script>` instead.

| Layer | Runs | Covers |
|---|---|---|
| Layer 1, the harness | `pnpm test` | `columnAt`, anchor resolution and confidence, the click fallback's visibility filter |
| Layer 2, the DOM check | `pnpm e2e` | Cell mapping, gutter markers, computed tints, what a click opens |
| Layer 3, by hand | A person | Drag, popout windows, file writes |

Run the layer that covers what you changed:

| You changed | Run |
|---|---|
| Pure logic, such as offsets, parsing or `columnAt` | `pnpm test` |
| Decorations, gutters, the DOM or CSS | the above, then `pnpm e2e --build` |
| View caching, sidebar actions or workspace events | the above, then the by-hand list below |

`pnpm e2e` is deliberately not part of `pnpm test`, because it launches the Obsidian desktop app.

Layer 1 imports the real `columnAt`, but **reimplements** the block and row mapping, because that
step needs a live `EditorView`. A mirror can drift from the code it mirrors and keep passing, so the
real mapping is guarded by layer 2. That split is measured, not assumed. See "Checking the fixture
still bites".

## The committed fixture is an example, not the coverage

`test/fixtures/table-cases.md` and `test/fixtures/dom-check.js` cover where a highlight lands when
the target is inside a table, and whether a click on a target opens a popover. That is the shape
of bug they were built for. They say nothing about editing, keybindings, the popover's own actions
or the sidebar, and they never will, because the surface is too wide to enumerate ahead of time.

So treat them as a worked example and **write a fixture for the change you are making**. A passing
run of the existing fixture says nothing about your change until you have checked that the fixture
exercises it. The method, which is the transferable part:

1. **Name the observable first.** Write down what must be true afterwards, as something a script can
   read: a class on a specific element, a computed colour, a document length, a caret offset. "The
   highlight looks right" is not an observable. "`docDelta` is exactly -1 and the block still
   contains `-->`" is.
2. **Add the near-miss.** For every case that must fire, include one that must *not*. Two tables
   repeating the same cell text is the near-miss for cross-table marking, and a cursor one character
   away from a block edge is the near-miss for a delete guard. Without it you cannot tell a working
   check from one that always passes.
3. **Make each case identifiable from the outside.** Anchor on text unique in the document, so the
   script can find the element without counting DOM order, and so Obsidian reformatting the file
   cannot silently repoint it.
4. **Keep expectations as data at the top of the script**, one row per case, and have the script
   return JSON rather than log prose. A reviewer can then paste the result into the pull request.
5. **Separate "cannot tell" from "wrong".** Anything CodeMirror has not rendered is inconclusive, not
   failing. Name accepted gaps explicitly so a new break stays visible, and report a gap that starts
   passing so nobody leaves a stale expectation behind.
6. **Break the code on purpose.** A fixture that has never failed has not been shown to work. Record
   which mutation each layer catches, as below.

A fixture built that way is usually 20 lines of Markdown and 40 of assertions, and it is worth
keeping in `test/fixtures/` next to these two if the area is one people touch often.

## Layer 1: the harness

`test/fixtures/table-cases.md` covers the cases where a highlight depends on how Obsidian renders the
target: a body cell, a header cell, two tables repeating the same cell text, a row with no leading
pipe, an escaped pipe, a pipe inside inline code, alignment colons in the delimiter row, a table in a
callout, and a table in a list item. Section I adds a type and a status that the format does not
list, once inline and once on a table cell, and both must render like an ordinary open comment.
Section J adds an archived comment on inline text, which must get no highlight and must not open
on a click while Show archived is off.

`test/fixture-mapping.test.ts` runs the real `columnAt` over that fixture, asserts which cell each
comment maps to, and asserts that the cross-table cases resolve with `confidence:
"disambiguated"`. That last assertion is the one that keeps the cross-table cases honest:
`resolveTargets` falls back to `"first-occurrence"` when a `prefix` or `suffix` stops matching, and
without it a broken anchor still passes for any target whose first occurrence happens to be the
intended one.

`test/click-fallback.test.ts` runs the real `commentIdsAtClick` over a real `EditorState`. That
function picks what a click opens when it lands in the editor but not on a highlight, as it does
on a table cell in Live Preview. The tests pin that a resolved or archived comment opens only when
its setting shows it, and that a shown comment overlapping a hidden one still opens.

```bash
pnpm test
```

When the fixture changes, update the `EXPECTED` table in the same commit.

## Checking the fixture still bites

A fixture that cannot fail still reports success. Verify the split by breaking the plugin on purpose
and confirming the right layer notices. The layer 1 column is `fixture-mapping.test.ts` failures and
then failures across the whole Obsidian suite of 135 tests, measured against `src/editor-extension.ts`
when this guide was added. The layer 2 column was recorded with `pnpm e2e --build`, which rebuilds
`main.js` with the mutation in it, when the DOM check was written.

| Mutation | Layer 1 | Layer 2 |
|---|---|---|
| `columnAt` stops honouring `\|` as an escape | 3 fail, 4 suite-wide | `FAILURES: ["t6","t7"]` |
| `columnAt` stops subtracting the leading pipe | 9 fail, 15 suite-wide | 7 cases, t2 to t4, t7, t8, t10, t11 |
| Header row mapping off by one (`delimiterRow - 1` becomes `delimiterRow`) | **17/17 and 135/135 still pass** | `FAILURES: ["t3"]` |
| `commentIdsAtClick` matches every resolved target instead of `visibleComments` | 0 fail, 3 suite-wide | `FAILURES: ["click:t14"]` |

The last row was measured against a suite of 156 tests when the click checks were added.

The third row is the reason layer 2 is not optional: it is the shape of bug the mirror cannot see.
Re-run the first three after changing `markTableCells` or `columnAt`, and the last after changing
`commentIdsAtClick`, `visibleComments` or the click handler in `src/main.ts`. If a mutation stops
being caught, or its count moves, the fixture has gone stale.

Expect the mutation *text* to rot faster than the mutations themselves. A refactor that moves the
escape test out of `columnAt` into a helper leaves the first row's edit inapplicable while an
equivalent mutation is still caught, so re-target the edit rather than concluding coverage was lost.

To cover the mapping in layer 1 as well, extract the offset-to-cell resolution out of
`markTableCells` into an exported pure function taking the block text and an offset, and import it
in the harness. That refactor has not been done.

## Layer 2: the DOM check

`dom-check.js` runs inside Obsidian's renderer, where the plugin's decorations actually exist. There
are two ways to get it there: a harness that starts its own throwaway Obsidian, and the Obsidian CLI
against an app you already have open. Use the harness to verify a change. Use the CLI to explore,
or to drive edits by hand.

### Unattended: `pnpm e2e`

```bash
pnpm e2e                    # the main.js from the last pnpm build
pnpm e2e --build            # rebuild main.js first
pnpm e2e --keep             # keep the temp vault and profile for inspection
```

`test/e2e/run.mjs` creates a temp directory holding a vault and an Obsidian profile, copies in the
build and `table-cases.md`, and launches Obsidian with `--user-data-dir` pointing at that profile.
The profile is where Obsidian keeps its vault registry, localStorage and single-instance lock, so
this is a second, independent app: it opens only the temp vault, never hands off to an Obsidian
you have running, and never reads or writes your own vault list. It turns Restricted Mode off and
enables the plugin through the API, opens the fixture, runs `dom-check.js` over the DevTools
protocol and deletes the temp directory. The whole run takes a few seconds.

It needs Node 22 or later and nothing else. The DevTools client is Node's built-in `WebSocket`, so
there is no Playwright dependency, and because nothing goes through `code=`, there is no payload
ceiling either. It looks for Obsidian at the default macOS location, and `OBSIDIAN_BIN` points it
at another install.

It exits 0 only when `FAILURES` and `INCONCLUSIVE_offScreen` are both empty and the renderer logged
no console errors or uncaught exceptions while the plugin loaded. Exit 1 is a test failure. Exit 2
means the harness could not run, and a 90-second watchdog guarantees it exits. The summary is
printed and written to `test/e2e/results/latest.json`, with the full per-case rows and a screenshot
beside it. That directory is ignored by git.

The window is emulated at 6000px tall, so CodeMirror renders the whole fixture and nothing is
off-screen. A longer fixture may need more.

Two things it does that are easy to miss when changing it:

- **It runs the version you actually use.** A fresh profile would run the asar bundled with the
  installer, which can be several releases behind the one Obsidian has auto-updated itself to, so
  the harness copies the newest `obsidian-*.asar` from your real profile into the temp one, read
  only. `OBSIDIAN_BUNDLED=1` tests the installer's copy instead.
- **It retries once inside a sandbox.** Chromium cannot create its own sandbox inside one that
  already exists, which is the case in some terminal hosts and automated shells. The GPU process
  dies with "GPU process isn't usable" and takes the app with it. The harness recognises that and
  relaunches with `--no-sandbox --disable-gpu-sandbox --in-process-gpu`, and says so. `E2E_FLAGS`
  passes switches explicitly, and `E2E_DEBUG=1` streams Obsidian's own output and each wait.

### Reading the result

The script returns JSON: a row per case with the element it landed on, whether that element is the
right `<td>` or `<th>`, its type class and its computed tint, plus `FAILURES`,
`INCONCLUSIVE_offScreen`, `knownGapsStillFailing` and `knownGapsNowPassing`. Read `FAILURES` first.
Cases in `knownGapsStillFailing` fail for a reason recorded in the script itself, so a new break
stays visible.

Read `knownGapsNowPassing` second. A gap that gets fixed is otherwise invisible: it leaves
`knownGapsStillFailing` and is excluded from `FAILURES`, so the run looks clean while
`fixture-mapping.test.ts` carries on asserting the old behaviour and passing. When a case appears
there, delete its `KNOWN_GAPS` entry and update its `EXPECTED` row in the same commit. This is not
hypothetical: t8, the callout table, was fixed before this guide was first written and sat in
`KNOWN_GAPS` until the harness's first run reported it.

t11 is a resolved comment and is only decorated when the **Show resolved** setting is on. The script
reports that setting and annotates t11 rather than failing it when it is off.

`clicks` holds one row per click case, and each checks whether the popover shows that comment's
content after a click dispatched at the target's coordinates. The archived t14 is clicked on its
text and must not open while **Show archived** is off, and it is left out when that setting is on.
t1 is clicked on its line element rather than on its highlight, so only the fallback can open it,
and it must open. t2 is clicked on its table cell, which carries the highlight class, and must
open. A failed click case appears in `FAILURES` as `click:<id>`, and one whose target is not
rendered appears in `INCONCLUSIVE_offScreen` the same way. The check also asserts
`archivedUnmarked`, which fails if t14 gets a highlight while Show archived is off.

### By hand, through the Obsidian CLI

Obsidian 1.12 and later ship a CLI that talks to the running app. It is the way to poke at a live
document, and the rest of this section is about that path.

Enable it once per machine under Settings > General > Command line interface, then turn it on and
register it. Restart your terminal afterwards, or use the binary directly:

```bash
export PATH="$PATH:/Applications/Obsidian.app/Contents/MacOS"
obsidian help          # full command list, always current
```

### Setting up a scratch vault

There is no CLI verb for creating or opening a vault, so this part is manual, once:

1. In Obsidian, choose **Open another vault** and create an empty one. Note its **name**, because
   CLI commands take the vault name, not its path.
2. Under Settings > Community plugins, turn **off** Restricted Mode. A new vault has it on, and a
   plugin cannot load until it is off. From then on `obsidian vault="$V" plugins:restrict off` does
   it.

Never use a vault you care about, and never use one with git sync enabled, because it will commit
and push your test files.

### Installing the build under test

```bash
V="MyScratchVault"                  # vault NAME, not path
VAULT_PATH="$HOME/path/to/$V"

pnpm build
unzip -o build/plugin.zip -d "$VAULT_PATH/.obsidian/plugins"   # unpacks to markdown-comments/

obsidian vault="$V" plugin:enable id="markdown-comments"   # needed the first time only
obsidian vault="$V" plugin:reload id="markdown-comments"   # after every rebuild
```

`plugin:reload` does not load a plugin that has never been enabled. Skip `plugin:enable` on a fresh
vault and you get `gutterPresent: false` with every case failing, which reads exactly like a plugin
bug.

### Running the check

```bash
cp test/fixtures/table-cases.md "$VAULT_PATH/"
# wait for it to appear in the file list before opening it
obsidian vault="$V" open path="table-cases.md"
obsidian vault="$V" eval code="$(sed '/^[[:space:]]*\*/d;/^\/\*/d;/^[[:space:]]*\/\//d' test/fixtures/dom-check.js)"
```

The result reads as above.

### Other commands

| Command | Use |
|---|---|
| `dev:console level=error` | Did anything throw during that click? |
| `dev:errors` | Captured errors, independent of console noise |
| `dev:dom selector=".mc-comment-gutter" css=width` | Measure a rule instead of arguing about specificity |
| `dev:screenshot path=out.png` | Visual comparison of a theme or layout change |
| `command id="markdown-comments:add-comment"` | Fire a plugin command from a script |
| `commands filter=markdown-comments` | List this plugin's command ids |

### Driving real edits, not just reading the DOM

`eval` reaches the live `EditorView` through `leaf.view.editor.cm`, so keystrokes and their effect on
the document are assertable too. This is how to test anything in the editing path, such as hide
ranges, keymaps and atomic ranges, without asking a person to type.

```js
const cm = leaf.view.editor.cm;
const key = (k, mods = {}) =>
  cm.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...mods }));

const before = cm.state.doc.toString();
cm.dispatch({ selection: { anchor: someOffset } });   // place the caret
key("Backspace");                                      // run the real keymap
const after = cm.state.doc.toString();
// assert on after.length - before.length, and on what survived
```

### A dispatched caret can sit where no user can put one

This is the trap that does the most damage, because it manufactures findings that look real.

`EditorView.atomicRanges` constrains cursor *motion*. A programmatic `dispatch({selection})` is not
motion, so it lands anywhere, including offsets the user can never reach. Build a test on a
dispatched caret and you can "reproduce" a bug that does not exist.

The shape it takes here: a comment block is hidden by a `Decoration.replace`. Dispatch the caret to
the near side of one, send `Shift+ArrowRight` and `Backspace`, and the comment is destroyed, which
looks like a serious bug until you try to reach that caret position with keys. Navigating with
`ArrowDown` and `End` parks the caret on the *far* side of the block, because atomic motion steps
over the whole span in one move. The near side is unreachable, so nothing was wrong.

**So reach the position with key events before believing a finding.** Start from an offset a user
can reach, navigate with `ArrowDown`, `End` or `ArrowRight`, and assert where the caret actually
landed. If a real motion cannot get there, there is no bug.

```js
cm.dispatch({ selection: { anchor: 0 } });   // offset 0 is always reachable
key("ArrowDown"); key("End");                 // navigate the way a user would
const caret = cm.state.selection.main.anchor; // assert on this, do not assume it
```

The corollary is that a passing atomicity check is worth more than it looks: if motion cannot place
the caret beside a hidden range, no keyboard editing can damage it. Some states cannot be
synthesised at all, notably multiple cursors, which are listed under layer 3.

### The editor holds its own buffer

Overwriting the fixture on disk does not reload an open note, so a second case can silently run
against the previous case's mutated document. Re-read the document inside the script for each case,
reset it with an explicit `changes` transaction, or use a fresh filename.

### Viewport clipping will fool you

CodeMirror renders only the visible viewport, so a comment whose cell has scrolled out of the DOM
looks identical to one the plugin failed to mark. Four cases failing together at the bottom of a
document usually means the bottom is not rendered.

`dom-check.js` separates the two and reports the unrenderable ones as `INCONCLUSIVE_offScreen`.
`pnpm e2e` avoids it with a tall window. By hand, scroll and re-run, or drive the scroll from the
same script:

```bash
obsidian vault="$V" eval code='(()=>{const l=app.workspace.getLeavesOfType("markdown").find(x=>x.view?.file?.path==="table-cases.md");const s=l.view.containerEl.querySelector(".cm-scroller");s.scrollTop=s.scrollHeight;return "bottom"})()'
```

## Layer 3: what still needs a person

None of this is scriptable:

- Sidebar actions writing to the correct file. Verify with `git diff` in the vault, not the UI.
- Dragging the comments sidebar into the main tab area, then acting on a comment. That changes which
  workspace root the leaf belongs to.
- A document open in a popout window while the sidebar has focus in the main window.
- Closing a tab with the sidebar still open, then acting on a comment.
- **Multiple cursors.** Obsidian creates them with Cmd+click, which cannot be synthesised faithfully,
  and Cmd+D produces non-empty selections instead. A dispatched multi-cursor selection proves the
  code path but not that a user can construct it, so this one needs a person: Cmd+click a second
  cursor and press the key. A guard that reads only `selection.main` passes every script you can
  write and still loses data under a second cursor, so this one earns the minute it costs.
- Whether a layout change is visible against a real theme.

All but the last have each hidden a real bug.

## Gotchas

Most of these are about the by-hand CLI path. `pnpm e2e` handles them for you.

**The cached Markdown view can go stale.** `lastActiveMarkdownView` in `src/main.ts` remembers the
last note so that sidebar actions still have a target while the sidebar has focus. Acting on a stale
view writes to the wrong file. It is guarded lazily by `getValidView()`, which rejects a view whose
leaf no longer holds it, rather than eagerly in the `active-leaf-change` handler. Read that before
changing anything in that path. Leaves in popout windows and side panels do not behave like
main-area leaves.

**Status beats type in the stylesheet.** `.mc-status-open` is declared after the `.mc-type-*` rules
at equal specificity, so every open comment renders green regardless of type, and the user's opacity
setting is bypassed. The stylesheet describes these rules as unscoped and preserved as-is, so this is
accepted rather than intended. Do not change it inside an unrelated change, because it alters every
comment in every vault.

**Table-cell gutter markers need `@codemirror/view` 6.18.1 or later.** A rendered table is a block
replaced by a widget, so its gutter marker comes only from the `widgetMarker` hook. That hook
landed in 6.11.0, but only 6.18.1 calls it for gutters on lines covered by a block replace
decoration, which is the table case, so 6.18.1 is the real floor. Obsidian supplies its own
`@codemirror/view` at runtime, so on an older Obsidian the table-cell markers disappear without any
error, while highlights and every other marker keep working. `minAppVersion` is not raised to
match, because which Obsidian release first bundled 6.18.1 is not known, and a guess would lock out
users whose Obsidian works.

**Obsidian reformats tables.** Opening a note pads table cells to aligned widths, which moves byte
offsets and can break a `prefix` or `suffix` anchor written against the old spacing. Tables B, C, E
and H in the fixture are pre-padded in Obsidian's own style so it has nothing left to change. Section
D is deliberately left unpadded and without leading pipes, because that is the case under test. It
survives re-padding today because t5 and t6 anchor on unique `exact` text.

**Name the vault, and name it first.** `vault=` is honoured only as the first argument. After the
command verb it is silently ignored and you get an answer from whichever vault was last focused,
possibly someone's real notes. `obsidian vault="$V" eval ...` is right, and `obsidian eval ...
vault="$V"` answers from the wrong vault without saying so.

**The `obsidian` binary can disrupt a running Obsidian.** Bound every call with a timeout, and never
leave one running in the background, because an unbounded call holds the Electron instance and makes
the app unresponsive. Keep tests of limits or error behaviour away from an Obsidian that someone is
working in.

**Several Obsidian windows means several documents.** A popout window has its own `document`, so
`document.querySelector` in `eval` sees the main window only, and `.workspace-leaf.mod-active` can
match a leaf in a window you are not measuring. `dom-check.js` finds its leaf through
`app.workspace.getLeavesOfType("markdown")` and the file it holds, takes the element from
`leaf.view.containerEl`, and resolves styles with that element's own `ownerDocument.defaultView`.
Copy that pattern, because the naive version reports everything as missing.

**`obsidian open` no-ops on a file the vault has not indexed yet**, leaving the previous note active
so the check measures that instead. `dom-check.js` refuses to run in that case and names the file it
found.

**`code=` has a ceiling around 8KB, and going over it fails silently.** The CLI binary is a
launcher as well as a client. An argument it cannot service as a CLI falls through to launching the
app, so an oversized payload prints nothing at all, with no error and no exit code. `dom-check.js`
is over that line as source, so the recipe above pipes it through `sed` to drop the comment lines,
which takes it to roughly 7.7KB and leaves the comments in the committed file where they are
useful. That is close to the ceiling, so re-check the stripped size if you add to the script.

**`eval` needs no file in the vault.** Pass the script from the package, stripped as above. Copying
it in works too, but a vault with git sync will commit and push your scratch files.

**A local build carries the version in `package.json`.** If the vault also has a released copy of
the plugin from the community catalog, Obsidian may offer an update that replaces your build
mid-test. Stamp a deliberately high version into the installed copy's `manifest.json` in the vault,
not into the committed source, and confirm it in Settings before testing. `pnpm e2e` does this for
its own temp vault.

## Using this on another Obsidian plugin

The layering is not specific to comments. Any plugin whose behaviour is CodeMirror decorations,
rendered-DOM manipulation or resolved CSS has the same gap, and the same three answers:

1. Extract the pure logic, such as offset maths, parsing and range resolution, and pin it with unit
   tests over a committed fixture.
2. Write one assertion script that runs inside the renderer and returns JSON. Keep expectations as
   data at the top, keep a named list of accepted gaps, and report off-screen cases as inconclusive
   rather than failed. `test/e2e/run.mjs` runs it unattended and is plugin-agnostic apart from its
   `FIXTURE`, its script path and the `[data-comment-ids]` readiness check, so it can be copied.
3. Write down the interactions that need a person, so a reviewer spends their minutes on those.

Then break the code on purpose and record which layer catches what, so the next person knows which
green result means something.
