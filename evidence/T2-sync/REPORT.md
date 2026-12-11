# T2: engine <-> tab sync with drawio diffPages / patchPages

Question (plan.md section 11, item 2): can an "engine" page and a "tab" page stay in sync both ways with drawio's own page diff/patch, without editing drawio, and is an agent patch applied on the engine exactly one undo step in the tab?

**Answer: yes to both, with one gap.** Two-way sync works, an agent patch is exactly one undo step in the tab, latency is a few ms. The gap is concurrent edits to the same property of the same cell: with naive symmetric sync the two pages swap values and diverge permanently. The plan's "daemon applies changes in order" design is what fixes this; the glue must not be symmetric.

## What was built (all in prototypes/sync/)

| File | Purpose |
|---|---|
| `server.ts` | node:http static server on 127.0.0.1:4802 for `vendor/drawio/src/main/webapp` (prebuilt `js/app.min.js`), plus a `ws` relay at `/relay?role=engine\|tab` that forwards to the other peer. Has a `hold()` hook so tests can force concurrent edits. |
| `glue.js` | Injected with Playwright `addInitScript`. No vendor file is edited. |
| `sync.test.ts` | Vitest + playwright-core (`chromium.launch({channel:'chrome'})`, headless, two pages), scenarios (a) to (f). Writes screenshots and `results.json` into `evidence/T2-sync/`. |
| `vitest.config.ts` | Includes only this folder, sequential files. |

### How the glue works (the intended way)

drawio already does this for embed mode (`EditorUi.js`, search `embedShadowPages`, `embedDiffSync`) and for file sync (`DrawioFile.js`, `DrawioFileSync.js`). The glue copies that pattern:

1. Keep a **shadow** = `ui.clonePages(ui.pages)` of the last synced state.
2. On every local `mxEvent.CHANGE` of `graph.model`: `diff = ui.diffPages(shadow, ui.clonePages(ui.pages))`. If non-empty, send it; shadow = the new clone.
3. On receive: set a `remote` flag, call `ui.getCurrentFile().patch([diff], null, /*undoable*/ true)`, clear the flag, then shadow = fresh clone. `DrawioFile.patch` calls `applyPatches` -> `patchPages` inside one `model.beginUpdate/endUpdate`, so the whole patch is one `mxUndoableEdit`. The listener ignores events while `remote` is set, and the shadow is reset to the exact current state, so nothing echoes (verified: tab `sent: 0` after applying).
4. Initial state: tab sends `hello`, engine replies with `ui.getFileData()`, tab calls `ui.setFileData(xml)`. Both pages need the same page IDs, otherwise `diffPages` sees "page removed + page inserted".
5. Ack message back with the message id, used for round trip timing.

`DrawioFile.patch(patches, resolver, undoable, sendChanges, mergeInserts)`: with `undoable=false` the undo history is restored afterwards (the patch is not undoable); with `true` it is one edit.

### Getting the EditorUi instance with plugins off

`Draw.loadPlugin` only exists when plugins are on (`App.initPluginCallback` is skipped when `offline=1`). The glue instead wraps `App.main` (called once on window load) from the init script and gets the `ui` in its callback. This needs no vendor edit and no plugin loading.

### URL params for offline, no storage dialog

`/?offline=1&local=1&splash=0&lang=en` (read in `js/diagramly/App.js`):

- `offline=1`: no Google/OneDrive/Trello/GitHub script loading, no plugin loading, no service worker, no realtime collab (`App.js` lines around 480, 1315, 1399-1409).
- `local=1`: the editor opens a blank local file directly (`App.js` ~2777), no "Save to" dialog.
- `splash=0`, `lang=en`: no splash, fixed language.

Verified with a request listener during probing: zero requests outside 127.0.0.1:4802, no dialog in the screenshot.

## Commands

```
unset -f node npm npx pnpm; export PATH=/opt/homebrew/bin:$PATH
cd /Users/qtphoang/Dev/Works/Indie/diagent
npx vitest run prototypes/sync --reporter=verbose
```

## Real test output

```
RUN  v5.1.2 /Users/qtphoang/Dev/Works/Indie/diagent

 ✓ prototypes/sync/sync.test.ts > drawio diffPages/patchPages sync between engine and tab > (a) engine adds 3 nodes + edge in one update, tab shows them 2648ms
 ✓ prototypes/sync/sync.test.ts > drawio diffPages/patchPages sync between engine and tab > (b) user moves and relabels a node in the tab, engine sees it 3840ms
 ✓ prototypes/sync/sync.test.ts > drawio diffPages/patchPages sync between engine and tab > (c) concurrent edits to different cells both survive 2023ms
stdout | prototypes/sync/sync.test.ts > drawio diffPages/patchPages sync between engine and tab > (d) concurrent edits to the same cell: documents what happens
(d) result {"d1_sameProperty":{"engine":"FROM-TAB","tab":"FROM-ENGINE","converged":false},"d2_differentProperties":{"engine":{"id":"b","value":"LABEL-E","vertex":true,"edge":false,"source":null,"target":null,"x":333,"y":40},"tab":{"id":"b","value":"LABEL-E","vertex":true,"edge":false,"source":null,"target":null,"x":333,"y":40},"converged":true}}

 ✓ prototypes/sync/sync.test.ts > drawio diffPages/patchPages sync between engine and tab > (d) concurrent edits to the same cell: documents what happens 4969ms
 ✓ prototypes/sync/sync.test.ts > drawio diffPages/patchPages sync between engine and tab > (e) one Ctrl/Cmd+Z in the tab reverts the whole engine patch (and nothing else) 2376ms
stdout | prototypes/sync/sync.test.ts > drawio diffPages/patchPages sync between engine and tab > (f) latency of a round trip
(f) result {"smallEdit_roundTripMs":{"n":40,"median":4.4,"p95":14.8,"max":14.8},"enginePatch100Cells_toTabVisibleMs":40,"note":"round trip = local edit in tab until ack from engine (diffPages + clonePages + ws + patch on engine + ack)"}

 ✓ prototypes/sync/sync.test.ts > drawio diffPages/patchPages sync between engine and tab > (f) latency of a round trip 2424ms

 Test Files  1 passed (1)
      Tests  6 passed (6)
   Start at  23:00:54
   Duration  19.49s (tests 99%, import 1%)
```

`evidence/T2-sync/results.json` holds the raw numbers (written by the test).

## Per scenario

| Scenario | Result | Notes |
|---|---|---|
| (a) engine adds 3 nodes + edge in one model update, tab shows them | **works** | Tab has `a,b,c,e1` with right labels, geometry, edge source/target. Tab applied 1 patch, sent 0 (no echo). Hashes (`getHashValueForPages`) match. |
| (b) user drags a node with the real mouse and relabels it (F2 + typing) in the tab, engine sees it | **works** | Engine got label `Browser` and new geometry (160,137). Hashes match. |
| (c) concurrent edits to different cells (engine relabels `b`, tab moves `c`, relay held so neither sees the other first) | **works** | Both edits survive on both pages, hashes match. |
| (d1) concurrent edit, same cell, same property (both set label of `b`) | **fails to converge** | engine ends with `FROM-TAB`, tab ends with `FROM-ENGINE`: each side applied the other's patch over its own value, they swapped, hashes differ, and nothing corrects it later. No exception. |
| (d2) concurrent edit, same cell, different properties (label vs x) | **works** | Both pages: label `LABEL-E` and x 333. Merge is per property. |
| (e) one Ctrl/Cmd+Z in the tab after an engine patch | **works** | Setup: tab had one own edit (undo stack size 1). Engine patch (4 cells) -> stack size 2, so the patch is exactly 1 edit. One real `ControlOrMeta+z` -> `next` index 1, tab cells = `[mine]` (all four patch cells gone, the user's own earlier node kept), and the undo itself propagated to the engine (`[mine]`). Redo (`ControlOrMeta+Shift+z`) brought all four back on both pages. |
| (f) latency | **works, fast** | See below. |

### Latency (headless Chrome, same machine, loopback ws)

- Small edit (relabel one node), tab edit -> clonePages + diffPages -> relay -> patch on engine -> ack back in tab, 40 samples: **median 4.4 ms, p95 14.8 ms, max 14.8 ms**.
- Engine adds 100 vertices in one update, until the tab shows all of them: **40 ms**.
- Caveat: these pages are tiny. `clonePages` + `diffPages` runs on every model change and scales with the diagram size, not the patch size. Needs a re-measure on a 500+ cell diagram before relying on it (drawio's own `diffPages` has `skipCells` / `changedCells` arguments to narrow the work, see `DiffSync.js` `diffPages`).

### Screenshots (real Playwright screenshots, engine left, tab right, composed in a simple HTML page)

- `01-engine-and-tab-before.png`: both empty.
- `02-after-engine-patch-tab.png`: Client, API, DB and the "calls" edge in both.
- `03-after-tab-edit-engine.png`: node dragged and renamed Browser in the tab, engine shows the same.
- `04-after-undo.png`: after one Ctrl/Cmd+Z in the tab: patch gone on both, user node kept.

## Findings and things to know

1. **Undo of remote changes works**, but only because `patch(..., undoable=true)` is used. Per the code, existing history stays COMPLETE across patches and edits that point at changed cells are repaired at execute time (comment in `DrawioFile.patch`). Not tested: undo of a local edit on a cell that an engine patch has since deleted (drawio claims to repair it).
2. **Undo is a local change like any other**: the undo in the tab is diffed and sent to the engine. So a user Ctrl+Z can silently remove the agent's work on the engine. That is the desired behaviour for the plan, but the daemon should write the file after it.
3. **The "Unsaved changes" banner shows on the engine page too** (visible in screenshots): the engine's `LocalFile` is marked modified by patches. The daemon owns saving, so this is cosmetic but the engine page should disable autosave and its prompts, and `ui.getFileData()` is the thing to persist.
4. **Conflict policy is not in diffPages/patchPages**. They give per-property merge for non-overlapping edits (d2, c) but last-applied-wins per property, which in a symmetric topology means swapped values (d1). drawio's real-time layer (`DrawioFileSync.js`) uses a server that orders messages plus the `resolveCrossReferences` / `adoptTheir*` helpers in `DiffSync.js` for structural conflicts (deleted parent, moved terminal). Those were not exercised here.
5. Page IDs must match on both sides; the initial load has to go through the engine's data.
6. Glue only syncs the pages' cell models and view state that `diffPages` covers. Selection, scroll and zoom are not synced (good). Reactive changes made by drawio during a patch (layout manager) get absorbed into the shadow and are not forwarded, so they could differ between pages. Not observed in the tests.

## Recommendation

**Keep the `diffPages` / `patchPages` approach** (via `DrawioFile.patch(..., undoable=true)`), no drawio change needed. It meets both requirements: two-way sync with no echo, and one agent patch = one undo step. Latency is not a concern.

Changes to the plan before building it for real:

- Make the daemon the **single ordering point**, as section 2 already says, not a symmetric relay. Suggested protocol: every diff carries a base revision; daemon applies in arrival order, rebroadcasts the accepted result to every other client; a client that sent a diff while an older remote one was in flight rebases by re-diffing its shadow against the daemon state. A cheap version for the MVP: after the engine applies a tab diff, it computes `diffPages(expected, actual)` and, if non-empty, sends that residual back so both pages converge on the engine's state (engine wins on same-property conflicts).
- Add a **checksum check** to every message (`ui.getHashValueForPages`, as embed mode does with `checksum` / `checksumMismatch`) and fall back to a full `setFileData` resync on mismatch. The test used the hash to detect (d1).
- Add a test for diagrams of 500+ cells, multiple pages, and a patch that deletes a cell the user is editing.

## Left out

- A convergence fix for (d1): documented, not implemented.
- Multi-page diagrams, page add/remove/reorder sync.
- Cross-browser (only Chrome stable channel).
