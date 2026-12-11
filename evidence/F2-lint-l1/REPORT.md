# F2 L1 geometry lint: report

Code: `packages/lint/src/l1.ts` (`lintScene`), `packages/lint/src/geometry.ts` (helpers), re-exported from `packages/lint/src/index.ts`.
Tests: `packages/lint/test/l1.test.ts`, `packages/lint/test/l1-geometry.test.ts`. Fixtures: `test/fixtures/lint-l1/*.json`.

## Rules

| Rule | Severity | Fixture | Result (exactly this rule only) |
|---|---|---|---|
| L1.overlap | error | overlap.json | pass, ids [A, B] |
| L1.edge-through-node | error | edge-through-node.json | pass, ids [e1, C] |
| L1.label-overflow | warning | label-overflow.json | pass, ids [A] |
| L1.label-overlap | warning | label-overlap.json | pass, ids [e1, e2] |
| L1.edge-crossings | warning | edge-crossings.json | pass, 6 crossings, 5 edge ids |
| L1.isolated-node | warning | isolated-node.json | pass, ids [C] |
| L1.low-contrast | warning | low-contrast.json | pass, 1.61:1 |
| L1.small-font | warning | small-font.json | pass, fontSize 6 |
| (none) | - | clean.json | pass, no issues |

Every fixture is validated with `MeasuredScene.parse`. Visual: `l1-fixtures.png` (offending ids in red). Test output picture: `l1-tests.png`.

## Design notes

- Perf: one uniform grid (128 px cells) broad phase `forEachBoxPair` over vertex bounds, label boxes and edge segments; a pair spanning several cells is reported once, from the cell of its intersection corner. Only pairs in the same cell reach the exact tests.
- Assumptions are listed at the top of `l1.ts` (containers skipped for label-overflow, shared terminals not crossings, pairs of already overlapping vertices not repeated as label-overlap, empty-label text shapes ignored for overlap).
- low-contrast uses the literal rule (also applies to empty labels); unparseable colors (not #rgb or #rrggbb) are skipped.
- small-font also applies to edges that have a label and a fontSize.

## Perf numbers

1000 vertices (with labels) + 1500 edges, grid layout with neighbour edges (test `L1 perf`):
`L1 perf: cold 3.8 ms, best of 5 warm 1.4 ms, issues 0` (limit 150 ms).
Adversarial scratch run (not in the suite): 1000 random vertices + 1500 random long edges, which yields 21306 issues, takes about 310 ms; it is dominated by pair volume and issue output, not a realistic diagram.

## Real test output (`npx vitest run --reporter=verbose` in packages/lint)

```

 RUN  v5.1.2 /Users/qtphoang/Dev/Works/Indie/diagent/packages/lint

 ✓ test/l1-geometry.test.ts > segmentsIntersect > crossing X 1ms
 ✓ test/l1-geometry.test.ts > segmentsIntersect > disjoint 0ms
 ✓ test/l1-geometry.test.ts > segmentsIntersect > parallel 0ms
 ✓ test/l1-geometry.test.ts > segmentsIntersect > touching at an endpoint 0ms
 ✓ test/l1-geometry.test.ts > segmentsIntersect > T touch (endpoint on the other interior) 0ms
 ✓ test/l1-geometry.test.ts > segmentsIntersect > collinear overlapping 0ms
 ✓ test/l1-geometry.test.ts > segmentsIntersect > collinear touching at one point 0ms
 ✓ test/l1-geometry.test.ts > segmentsIntersect > collinear disjoint 0ms
 ✓ test/l1-geometry.test.ts > segmentsIntersect > collinear diagonal disjoint 0ms
 ✓ test/l1-geometry.test.ts > segmentsIntersect > zero length on a segment 0ms
 ✓ test/l1-geometry.test.ts > segmentsIntersect > zero length off a segment 0ms
 ✓ test/l1-geometry.test.ts > segmentsIntersect > two equal points 0ms
 ✓ test/l1-geometry.test.ts > segmentsIntersect > two different points 0ms
 ✓ test/l1-geometry.test.ts > segmentsIntersect > near miss 0ms
 ✓ test/l1-geometry.test.ts > segmentIntersectsRect > passes through 0ms
 ✓ test/l1-geometry.test.ts > segmentIntersectsRect > fully inside 0ms
 ✓ test/l1-geometry.test.ts > segmentIntersectsRect > one end inside 0ms
 ✓ test/l1-geometry.test.ts > segmentIntersectsRect > fully outside 0ms
 ✓ test/l1-geometry.test.ts > segmentIntersectsRect > passes by the corner diagonally without touching 0ms
 ✓ test/l1-geometry.test.ts > segmentIntersectsRect > touches a border from outside 0ms
 ✓ test/l1-geometry.test.ts > segmentIntersectsRect > touches a corner only 0ms
 ✓ test/l1-geometry.test.ts > segmentIntersectsRect > stops just short 0ms
 ✓ test/l1-geometry.test.ts > segmentIntersectsRect > zero length inside 0ms
 ✓ test/l1-geometry.test.ts > segmentIntersectsRect > zero length outside 0ms
 ✓ test/l1-geometry.test.ts > segmentIntersectsRect > segment along an edge, collinear 0ms
 ✓ test/l1-geometry.test.ts > segmentIntersectsRect > negative size never matches 0ms
 ✓ test/l1-geometry.test.ts > rectsOverlap / shrinkRect > overlap 0ms
 ✓ test/l1-geometry.test.ts > rectsOverlap / shrinkRect > touching edges is not overlap 0ms
 ✓ test/l1-geometry.test.ts > rectsOverlap / shrinkRect > corner touch is not overlap 0ms
 ✓ test/l1-geometry.test.ts > rectsOverlap / shrinkRect > tolerance: 1px sliver ignored, 2px kept 0ms
 ✓ test/l1-geometry.test.ts > rectsOverlap / shrinkRect > shrink 0ms
 ✓ test/l1-geometry.test.ts > forEachBoxPair > reports each intersecting pair exactly once, including multi-cell boxes 0ms
 ✓ test/l1-geometry.test.ts > forEachBoxPair > matches brute force on random boxes 2ms
stdout | test/l1.test.ts > L1 perf > 1000 vertices and 1500 edges lint in under 150 ms
L1 perf: cold 3.8 ms, best of 5 warm 1.4 ms, issues 0

 ✓ test/l1.test.ts > L1 fixtures > every fixture file is covered and parses as MeasuredScene 2ms
 ✓ test/l1.test.ts > L1 fixtures > overlap triggers exactly L1.overlap 3ms
 ✓ test/l1.test.ts > L1 fixtures > edge-through-node triggers exactly L1.edge-through-node 1ms
 ✓ test/l1.test.ts > L1 fixtures > label-overflow triggers exactly L1.label-overflow 1ms
 ✓ test/l1.test.ts > L1 fixtures > label-overlap triggers exactly L1.label-overlap 1ms
 ✓ test/l1.test.ts > L1 fixtures > edge-crossings triggers exactly L1.edge-crossings 1ms
 ✓ test/l1.test.ts > L1 fixtures > isolated-node triggers exactly L1.isolated-node 1ms
 ✓ test/l1.test.ts > L1 fixtures > low-contrast triggers exactly L1.low-contrast 1ms
 ✓ test/l1.test.ts > L1 fixtures > small-font triggers exactly L1.small-font 1ms
 ✓ test/l1.test.ts > L1 fixtures > clean realistic scene has no issues 1ms
 ✓ test/l1.test.ts > L1 fixtures > crossingsWarnAt raises the threshold 1ms
 ✓ test/l1.test.ts > L1 edge cases > overlap: 1px sliver is tolerated, 2px is not 0ms
 ✓ test/l1.test.ts > L1 edge cases > overlap: ancestor and descendant pairs are fine, siblings overlapping are not 0ms
 ✓ test/l1.test.ts > L1 edge cases > overlap: empty text shapes are ignored 0ms
 ✓ test/l1.test.ts > L1 edge cases > edge-through-node: endpoints and their ancestors are exempt, border grazing is tolerated 0ms
 ✓ test/l1.test.ts > L1 edge cases > label-overflow: within 2px is fine; text shapes and containers are skipped 0ms
 ✓ test/l1.test.ts > L1 edge cases > label-overlap: label over a foreign vertex, but not over its own edge ends 0ms
 ✓ test/l1.test.ts > L1 edge cases > edge-crossings: counts pairs, ignores shared terminals, one issue with all edge ids 0ms
 ✓ test/l1.test.ts > L1 edge cases > isolated-node: needs at least one edge on the page; containers and text exempt 0ms
 ✓ test/l1.test.ts > L1 edge cases > low-contrast: defaults, threshold and short hex 0ms
 ✓ test/l1.test.ts > L1 edge cases > small-font: 9 passes, 8.9 fails 0ms
 ✓ test/l1.test.ts > L1 perf > 1000 vertices and 1500 edges lint in under 150 ms 14ms
stdout | test/lint.test.ts > perf > 2000-cell diagram lints in < 200 ms
perf 2001 cells: runs ms = 15.9, 11.7, 11.5, 16.2, 11.0

 ✓ test/lint.test.ts > L0 rules, one fixture each > valid.drawio -> no issues 4ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > bare-model.drawio -> no issues 1ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > compressed.drawio -> no issues 1ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > real-world.drawio -> no issues 1ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > invalid-xml.drawio -> L0.invalid-xml 1ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > missing-root-cells.drawio -> L0.missing-root-cells 1ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > duplicate-id.drawio -> L0.duplicate-id 1ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > missing-parent.drawio -> L0.missing-parent 1ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > unknown-parent.drawio -> L0.unknown-parent 1ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > dangling-edge.drawio -> L0.dangling-edge 1ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > edge-unconnected.drawio -> L0.edge-unconnected 1ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > vertex-no-geometry.drawio -> L0.vertex-no-geometry 0ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > parent-cycle.drawio -> L0.parent-cycle 0ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > edge-to-edge.drawio -> L0.edge-to-edge 0ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > compressed-broken.drawio -> L0.unknown-parent 0ms
 ✓ test/lint.test.ts > details > severities and ids 3ms
 ✓ test/lint.test.ts > details > duplicate ids are per page, and pages are reported by name 0ms
 ✓ test/lint.test.ts > details > cell 1 with wrong parent is a root-cell error 0ms
 ✓ test/lint.test.ts > details > non-drawio root element is invalid 0ms
 ✓ test/lint.test.ts > perf > 2000-cell diagram lints in < 200 ms 86ms
stdout | test/lint.test.ts > perf > first (cold) run is also under 200 ms
perf 2002 cells: 6.3 ms

 ✓ test/lint.test.ts > perf > first (cold) run is also under 200 ms 7ms

 Test Files  3 passed (3)
      Tests  76 passed (76)
   Start at  23:34:44
   Duration  397ms (import 39%, tests 38%, transform 17%, worker 6%)

```

`pnpm typecheck` (root): tsc --noEmit, no errors.
