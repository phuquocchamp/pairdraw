# F1 engine: report

## Files changed
- `packages/bridge/src/bridge.js`: layouts, scope, pin strategy, per-shape default sizes, `measure`, rule rename.
- `packages/bridge/test/bridge.test.ts`: 15 tests (was 8).
- `apps/daemon/src/engine.ts`: `Engine.measure(file, pageId?)`, `Engine.lint(file, pageId?)`, lint merged into every `PatchResult`, `createEngine().lint` wired. `hasLintScene` exported for tests.
- `apps/daemon/test/engine.test.ts`: 8 tests (was 4).
- Evidence: this file, `test-output.txt`, `shots.mts`, `layout-<8 presets>.png`, `pinned-no-overlap.png`, `shapes-default-sizes.png`.

## Decisions
- **Layout map:** spec value -> `EditorUi.CSV_ELK_LAYOUTS` key: verticalflow, horizontalflow, verticaltree, horizontaltree, organic map to themselves, `radialtree` -> `elkRadial`, `stress` -> `elkStress`; `circle` -> `{layout:'mxCircleLayout'}`. All go through `graph.createLayouts` and run sync (`executeSync`, or `execute` for circle) inside the patch update: still one undo step (tested). Old names (hierarchical, tree) are gone; the Zod enum rejects them (tested).
- **scope:** ELK: `cellFilter` (vertex in scope; edge only if both ends in scope). Circle has no cellFilter, so `isVertexIgnored`/`isEdgeIgnored` are overridden. Out-of-scope cells keep exact geometry (tested with ELK and circle). The pinned-anchor shift also skips out-of-scope cells/edges.
- **Pin strategy (push away):** ELK cannot fix nodes, so everything in scope is laid out, the result is shifted to stay anchored on the first pinned cell it moved, pinned cells are restored to exact coordinates, then each unpinned top-level vertex overlapping a pinned one (with 20 px gap) is pushed out along the axis of smallest move (up to 10 passes, since a push can hit another pinned cell). Bend points of edges touching a pinned or pushed vertex are cleared (they were computed for old positions). Limitation: a pushed node may now overlap another unpinned node; only pinned-vs-unpinned is guaranteed. Only the layer's direct children are considered (layout itself only runs on the default parent).
- **Default sizes:** rect/rounded 120x60, ellipse 120x80, rhombus 80x80, note 80x100, cylinder 60x80, actor 30x60, cloud 120x80, text sized from the label via `mxUtils.getSizeForString` (min 40x20). A partial geometry (only w or only h) takes the other from the shape default.
- **measure:** from `graph.view` states converted to model coordinates (scale/translate removed); label boxes from `state.text.boundingBox`; edge points from `state.absolutePoints`; colors normalized to `#rrggbb` (3/6/8 digit hex, named colors via computed style; `none`/`default` omitted); fontSize defaults to 12. A different `pageId` selects that page (same as applyOps), unknown page throws. Output validated with the spec's `MeasuredScene` schema in a test.
- **Lint:** `lint(file)` = `lintXml(exportXml)` + `lintScene(measure)` if `lintScene` exists. `lint` is imported as a namespace (`import * as lint`), so a missing `lintScene` export is just `undefined` (no L1), tests pass either way. `lintScene` exists right now, so the L1 test ran; the "no L1" counterpart is skipped (the `1 skipped`). PatchResult.ok stays true when lint finds errors (tested with an L0 issue). Failed patches return as before, without lint. `patch.pinned-not-moved` renamed.

## Results (real output in test-output.txt)
```
packages/bridge: Tests 15 passed (15)
apps/daemon:     Tests 20 passed | 1 skipped (21)   (2 files)
pnpm typecheck:  clean
node -e "import('.../apps/daemon/src/engine.ts')" -> [ 'Engine', 'createEngine', 'hasLintScene' ]
```
Screenshots rendered by the engine (Playwright, real drawio): `layout-verticalflow|horizontalflow|verticaltree|horizontaltree|radialtree|organic|stress|circle.png` on the same 10 node tree, `pinned-no-overlap.png` (2 orange pinned nodes placed where the layout would put others), `shapes-default-sizes.png` (actor and cylinder not stretched).

## Notes for others
- The `group` op in the bridge wraps children but measure/lint of nested coordinates is absolute; the test covers a labeled group.
- Not touched: spec, lint, engine-api.ts, vendor, docs. Not committed. Port 4801 only; no servers left running.
- Unrelated: in plan.md the sample `ElkLayout.MENU_PRESETS` keys are camelCase (verticalFlow) while CSV_ELK_LAYOUTS keys are lowercase; bridge uses the latter.
