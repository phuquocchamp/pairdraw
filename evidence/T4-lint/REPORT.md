# T4 lint (light mode, L0) report

## Files
- packages/lint/src/index.ts: lintXml(xml, opts?), lintFile(path). @xmldom/xmldom, node:zlib inflateRawSync for compressed pages, multi page, bare mxGraphModel, UserObject/object wrappers.
- packages/lint/src/cli.ts: node packages/lint/src/cli.ts <files...> [--json]; exit 1 on any error, 0 otherwise (2 on no args).
- packages/lint/test/lint.test.ts: 21 vitest tests.
- test/fixtures/lint/*.drawio: 15 fixtures.
- Evidence: cli-output.txt, test-output.txt, 01-cli-output.png, 02-test-results.png.

## Commands
- cd packages/lint && npx vitest run --reporter=verbose
- node packages/lint/src/cli.ts test/fixtures/lint/*.drawio [--json]

## Rules
| Rule | Severity | Fixture | Result |
|---|---|---|---|
| L0.invalid-xml | error | invalid-xml.drawio | exactly this rule |
| L0.missing-root-cells | error | missing-root-cells.drawio | exactly this rule |
| L0.duplicate-id (per page) | error | duplicate-id.drawio | exactly this rule |
| L0.missing-parent | error | missing-parent.drawio | exactly this rule |
| L0.unknown-parent | error | unknown-parent.drawio, compressed-broken.drawio | exactly this rule |
| L0.dangling-edge | error | dangling-edge.drawio | exactly this rule |
| L0.edge-unconnected | warning | edge-unconnected.drawio | exactly this rule |
| L0.vertex-no-geometry | warning | vertex-no-geometry.drawio | exactly this rule |
| L0.parent-cycle | error | parent-cycle.drawio | exactly this rule |
| L0.edge-to-edge | warning | edge-to-edge.drawio | exactly this rule |
| none | | valid, bare-model, compressed, real-world (3 pages, mixed compressed) | no issues |

## Test output
```

 RUN  v5.1.2 /Users/qtphoang/Dev/Works/Indie/diagent/packages/lint

stdout | test/lint.test.ts > perf > 2000-cell diagram lints in < 200 ms
perf 2001 cells: runs ms = 16.4, 12.5, 16.9, 10.8, 11.7

 ✓ test/lint.test.ts > L0 rules, one fixture each > valid.drawio -> no issues 4ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > bare-model.drawio -> no issues 1ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > compressed.drawio -> no issues 1ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > real-world.drawio -> no issues 1ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > invalid-xml.drawio -> L0.invalid-xml 1ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > missing-root-cells.drawio -> L0.missing-root-cells 0ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > duplicate-id.drawio -> L0.duplicate-id 1ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > missing-parent.drawio -> L0.missing-parent 0ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > unknown-parent.drawio -> L0.unknown-parent 10ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > dangling-edge.drawio -> L0.dangling-edge 1ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > edge-unconnected.drawio -> L0.edge-unconnected 1ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > vertex-no-geometry.drawio -> L0.vertex-no-geometry 1ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > parent-cycle.drawio -> L0.parent-cycle 1ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > edge-to-edge.drawio -> L0.edge-to-edge 4ms
 ✓ test/lint.test.ts > L0 rules, one fixture each > compressed-broken.drawio -> L0.unknown-parent 1ms
 ✓ test/lint.test.ts > details > severities and ids 4ms
 ✓ test/lint.test.ts > details > duplicate ids are per page, and pages are reported by name 0ms
 ✓ test/lint.test.ts > details > cell 1 with wrong parent is a root-cell error 0ms
 ✓ test/lint.test.ts > details > non-drawio root element is invalid 0ms
 ✓ test/lint.test.ts > perf > 2000-cell diagram lints in < 200 ms 87ms
stdout | test/lint.test.ts > perf > first (cold) run is also under 200 ms
perf 2002 cells: 8.7 ms

 ✓ test/lint.test.ts > perf > first (cold) run is also under 200 ms 9ms

 Test Files  1 passed (1)
      Tests  21 passed (21)
   Start at  22:56:53
   Duration  349ms (tests 76%, import 15%, transform 6%, worker 3%)
```

## Perf
2001 cells (warm): 16.4, 12.5, 16.9, 10.8, 11.7 ms. 2002 cells, single cold call: 8.7 ms. Limit 200 ms.

## CLI output (all fixtures)
```
test/fixtures/lint/bare-model.drawio: ok
test/fixtures/lint/compressed-broken.drawio: error L0.unknown-parent (page "Page-1", ids a): Cell "a" has parent "ghost" which does not exist.
    fix: Point parent at an existing cell id or add the missing container.
test/fixtures/lint/compressed.drawio: ok
test/fixtures/lint/dangling-edge.drawio: error L0.dangling-edge (page "Page-1", ids e1,ghost): Edge "e1" references non-existent cell(s): ghost.
    fix: Fix source/target to existing ids or remove the edge.
test/fixtures/lint/duplicate-id.drawio: error L0.duplicate-id (page "Page-1", ids a): Id "a" is used by 2 cells.
    fix: Give every cell a unique id within the page.
test/fixtures/lint/edge-to-edge.drawio: warning L0.edge-to-edge (page "Page-1", ids e2,e1): Edge "e2" connects to another edge "e1".
    fix: Connect to a vertex, or attach to a waypoint cell instead.
test/fixtures/lint/edge-unconnected.drawio: warning L0.edge-unconnected (page "Page-1", ids e1): Edge "e1" has no source, target or terminal points.
    fix: Connect it to cells or give it source/target points.
test/fixtures/lint/invalid-xml.drawio: error L0.invalid-xml: Invalid XML: Opening and ending tag mismatch: "mxCell" != "root"
    fix: Fix the XML syntax so the file parses.
test/fixtures/lint/missing-parent.drawio: error L0.missing-parent (page "Page-1", ids a): Cell "a" has no parent.
    fix: Set parent to a layer or container id, usually "1".
test/fixtures/lint/missing-root-cells.drawio: error L0.missing-root-cells (page "Page-1", ids 0,1): Invalid root cells: cell "1" (default layer) is missing.
    fix: Start the model with <mxCell id="0"/><mxCell id="1" parent="0"/>.
test/fixtures/lint/parent-cycle.drawio: error L0.parent-cycle (page "Page-1", ids a,b): Parent chain forms a cycle: a -> b -> a.
    fix: Break the cycle by re-parenting one of the cells.
test/fixtures/lint/real-world.drawio: ok
test/fixtures/lint/unknown-parent.drawio: error L0.unknown-parent (page "Page-1", ids a): Cell "a" has parent "ghost" which does not exist.
    fix: Point parent at an existing cell id or add the missing container.
test/fixtures/lint/valid.drawio: ok
test/fixtures/lint/vertex-no-geometry.drawio: warning L0.vertex-no-geometry (page "Page-1", ids a): Vertex "a" has no mxGeometry.
    fix: Add <mxGeometry as="geometry" .../> with x, y, width and height.

8 error(s), 3 warning(s) in 15 file(s)
exit=1
```

## Notes
- Edge-unconnected follows the task text (no source, no target, no terminal points). Edge with only one end set is not flagged.
- When cell 0 is missing, a parent of "0" is not also reported as unknown-parent (one root-cell issue instead).
- Contract: @diagent/spec Issue was sufficient; type imported, not redefined. cli.ts imports only types from spec, so Node runs it without resolving the workspace package.
