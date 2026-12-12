# I1: get_selection, export_diagram, screenshot with id labels

## What changed

- `get_selection`: the user's selection lives only in the tab (the engine page never has one). `apps/web/src/sync.js` sends `{t:"selection", page, ids}` 100 ms after every selection or page change. The hub keeps the latest per tab and forgets it when the tab closes. The tool returns the most recent selection among the open tabs, the page id, and the spec entry of each selected cell. `tabs: 0` means no editor is open.
- `export_diagram`: one page to SVG, PNG or PDF, written atomically to `out` (absolute, extension must match) or next to the diagram. SVG carries the whole file in its `content` attribute, like drawio's editable SVG. PNG and PDF take `scale` 1 to 4. PDF is `page.pdf()` of the rendered SVG, one page sized to the drawing.
- `screenshot` takes `page` and `labels`. With labels, the render page draws each cell id on the SVG before rasterising: nodes at their top left corner (red), edges at their middle (purple). Edge ids come from the spec. The diagram is not changed.

## Tests

- `apps/daemon/test/selection.test.ts` (3): no tab; real mouse clicks, Shift+click, Ctrl/Cmd+A with an edge, click on empty canvas, closed tab forgotten; two tabs, the latest click wins.
- `apps/daemon/test/export.test.ts` (5): SVG default path, embedded file has both pages, only page 1 drawn; PNG of page 2 and scale 2 doubles the pixels; PDF has exactly one page; bad `out`, extension, page and scale are refused; labelled screenshot has the same size as the plain one and differs from it.

## Evidence

- `export.svg`, `export.pdf`, `export-p2@2x.png`.
- `screenshot-labels.png`: the AWS invoice diagram (I4 fixture) with every node and edge id drawn.
