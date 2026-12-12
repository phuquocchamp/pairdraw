# I4: token cost of spec and patch versus raw XML

Command: `tsx scripts/measure-tokens.ts evidence/I4-token-benchmark <fixtures>` (2026-12-12). Raw numbers: `tokens.json`, table: `table.md`.

## Method

- Tokens are counted by the real tokenizer. Each text goes to `claude -p --output-format json --tools "" --strict-mcp-config --setting-sources ""` with the prompt "Reply with the single word OK.". The count is `input_tokens + cache_creation_input_tokens + cache_read_input_tokens`. A baseline call with the text `x` is subtracted, so the numbers are the text alone (give or take one token). Model: `claude-opus-5-5`.
- Every text is counted twice. The two runs agreed exactly in the final run. In a first run the two baselines differed by 40 tokens (3183 and 3143, cache state), which showed up as a 40-token spread; the final table has none.
- Fixtures (`fixtures/`), all written by the engine, so the XML is what Diagent saves on disk:
  - `flowchart.drawio`: 9 nodes, 10 edges, ELK layout.
  - `aws-invoice.drawio`: the H2 AWS invoice architecture, 49 nodes (AWS4 icons, nested groups), 31 edges with waypoints and styles.
  - `large-250-nodes.drawio`: 250 nodes in a grid, 249 edges (a tree).
- Read: the `.drawio` XML versus the spec of `get_diagram`, indented (the old output) and compact (the new output).
- Edit: one typical change (add a node, connect it, rename an existing node). An agent without Diagent writes the whole file back; with Diagent it sends one `patch_diagram` call.

## Result

| Diagram | Nodes | Edges | Read: XML | Read: spec, indented | Saving | Read: spec, compact | Saving | Edit: XML rewrite | Edit: patch | Saving |
|---|---|---|---|---|---|---|---|---|---|---|
| flowchart | 9 | 10 | 2207 | 1226 | 1.8x | 804 | 2.7x | 2426 | 165 | 14.7x |
| aws-invoice | 49 | 31 | 15335 | 5886 | 2.6x | 3905 | 3.9x | 15553 | 168 | 92.6x |
| large-250-nodes | 250 | 249 | 46144 | 28058 | 1.6x | 17791 | 2.6x | 46364 | 172 | 269.6x |

## Findings

- Reading costs 2.6x to 3.9x fewer tokens with the compact spec. The gain is largest on styled diagrams (AWS icons carry long style strings that the spec leaves out) and smallest on plain boxes, where the spec still lists every geometry.
- Editing is where the gap is large: a patch costs about 170 tokens whatever the diagram size; a rewrite costs the whole file (15 to 270 times more).
- Indented JSON cost about 50% more than compact JSON for the same spec. `get_diagram` and the other tools now return compact JSON (`packages/mcp/src/index.ts`, asserted in `packages/mcp/test/mcp.test.ts`).
- Not measured: tokens of the screenshot image, and output tokens. The edit columns count the text as input tokens.

## Reproduce

```
tsx scripts/measure-tokens.ts <out-dir> evidence/I4-token-benchmark/fixtures/*.drawio
```

It needs a logged-in `claude` CLI and makes 2 baseline calls plus 2 calls per text (5 texts per diagram).
