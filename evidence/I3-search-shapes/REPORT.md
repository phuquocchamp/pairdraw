# I3: search_shapes

## How it works

- drawio ships a compressed index of every sidebar library (`Sidebar.prototype.searchIndexData`, about 8000 tags after `updateSearchIndex`). `searchEntries(query, count, 0, success, error, true)` searches it offline, including libraries that are not open.
- Its results are closures that build a sidebar thumbnail. The bridge runs them with `createVertexTemplateFromCells` and `createEdgeTemplateFromCells` swapped for a recorder, which yields the exact cell, style and size drawio would insert. Edges and multi-cell templates are skipped; duplicates (same style) are dropped.
- Bare style tokens (named styles such as `ellipse` or `image`) are spelled out from the graph stylesheet, so the result's `style` is a key/value record that `addNode` accepts as is.
- It runs in a scratch engine page tied to no file. Ranking is drawio's own.
- `inferShape` in the spec now also reads `shape=ellipse` and `shape=rhombus`, not only the bare token.

## Results (`queries.txt`)

`lambda` gives the AWS4 Lambda resource icon first, `s3` the S3 icons, `kubernetes pod` the Kubernetes pod icon, `gcp cloud sql` the GCP Cloud SQL icon, `azure functions` the Azure Function Apps icons.

## Limits

- drawio falls back to a phonetic match, so a nonsense query still returns shapes.
- Vendor words matter: `cloud sql` alone ranks Alibaba Cloud first.
- Azure icons are images under `img/lib/azure2/`: they render in the engine and the tab, but an exported SVG refers to that relative path.

## Tests

`apps/daemon/test/search-shapes.test.ts` (2): six queries across vendors with valid style keys and values and the limit; Lambda, cylinder and ellipse results go into `addNode` unchanged, the file has `aws4.lambda`, and the ellipse reads back as `ellipse`. `icons.png` shows the result.
