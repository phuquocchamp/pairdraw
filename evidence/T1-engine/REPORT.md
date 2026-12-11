# T1 engine: report

## Built
- `packages/bridge/src/bridge.js`: plain browser script, defines `window.diagent` = applyOps, getSpec, getSelection, snapshot (SVG string), exportXml, loadXml (plus undoDepth, undo for tests). No vendor edits.
- `packages/bridge/src/index.ts`: exports `bridgeScriptPath`.
- `apps/daemon/src/engine.ts`: `Engine` (static server on 127.0.0.1:4801, Chrome via playwright-core with bundled fallback, one page per file, open/applyPatch/getSpec/screenshot/save/close, plus `evaluate` for tests) and `createEngine()` adapter for `EngineApi` (done: applyPatch also saves on success; lint returns [] for now; extra `close()`).
- Tests: `apps/daemon/test/engine.test.ts` (4), `packages/bridge/test/bridge.test.ts` (8).
- Evidence: this file, `measure.mts`, `measure-output.txt`, `test-output.txt`, `01-diagram-after-ops.png`, `02-pinned-layout-before.png`, `02-pinned-layout.png`.

## Commands
```
unset -f node npm npx pnpm; export PATH=/opt/homebrew/bin:$PATH
cd apps/daemon && npx vitest run test/engine
cd packages/bridge && npx vitest run
cd apps/daemon && npx tsx ../../evidence/T1-engine/measure.mts
```
## Test output (real, see test-output.txt)
```
apps/daemon:     Test Files 1 passed (1), Tests 4 passed (4)
packages/bridge: Test Files 1 passed (1), Tests 8 passed (8)
```
Typecheck (tsc --noEmit strict on engine.ts + bridge index.ts): clean.
Covered: create from empty, update/remove/edge, one undo step, pinned layout unchanged, tree+organic run, pinned update warning, group, atomic failure (dup/unknown id), round trip save->reopen same spec, hand-written file, PNG screenshot, zero external requests.

## Latency (measure-output.txt, Chrome headless, M-series Mac)
- Browser launch: 454 ms. Cold start (launch + first drawio page ready, bridge injected): 1100 ms.
- applyPatch of 3 ops (addNode + addEdge + update), 50 runs: median 1.7 ms, p95 2.9 ms.
- applyPatch 1 op + save to disk, 50 runs: median 8.2 ms, p95 11.2 ms.
Lint time is not included (lint not wired).

## Plan item 1: works
Unmodified v32.8.3 runs headless; applyOps works via the bridge. URL params: `offline=1&local=1&stealth=1&splash=0&plugins=0&gapi=0&od=0&gh=0&gl=0&tr=0&lang=en`. With a Playwright route that aborts non-127.0.0.1 requests, 0 requests were blocked (nothing tried to leave the machine). No service-worker error once the server sends correct MIME types.
Caveats found:
1. `Draw.loadPlugin` does not exist in this mode, so the EditorUi is captured by an init script that wraps `App.main` (`window.__diagentUi`). This relies on drawio internals (`App.main(callback)`).
2. **Plan correction:** v32.8.3 removed `mxHierarchicalLayout`/`mxCompactTreeLayout`/`mxFastOrganicLayout`; layout is now ELK (`ElkLayout`, loaded in app.min.js). The bridge uses `graph.createLayouts([EditorUi.CSV_ELK_LAYOUTS[...]])` + `executeSync` (verticalflow / verticaltree / organic). It is sync, so one undo step holds.
3. Pinned handling: ELK lays out everything, the result is translated to stay anchored at the first pinned cell it moved, then all pinned cells are restored to exact coordinates. Others can overlap pinned cells (not avoided).
4. Spec ids are enforced unique (drawio would silently rename duplicates); a failed patch is rolled back (undo + redo entry dropped), PatchResult ok=false with error.
5. `update` that moves a pinned cell is ignored with warning issue `bridge.pinned-not-moved` (my rule name, not in spec).
6. Labels are html=1; plain text is escaped on write and decoded on read. Page ids from a loaded file are preserved.
7. `actor` default 120x60 looks stretched; callers should give geometry.
8. Edges added are in the default layer even if endpoints are inside a group.
9. snapshot is SVG, rasterised by Playwright in a second page (`screenshot`).

## Plan item 4: partly answered
Patch round trip is a few ms and cold start about 1.1 s (hook budget fine). The lint leg is not measured. Spec contract: no problems found, only the layout note above.

## Failed along the way
tsx injected `__name` into serialized page functions (fixed with string init script); passing a function as a string to `page.evaluate` did not call it with the arg (use real functions); undo depth must be read from `indexOfNextAdd`, not `history.length`. All fixed.

Not done: no pnpm add; `@diagent/bridge` is imported by relative path in engine.ts because apps/daemon has no dependency on it (add it to apps/daemon/package.json later). Did not touch engine-api.ts or main.ts.
