# Layout guidance

The `layout` op takes an `algorithm` and an optional `scope` (a list of ids).

| algorithm | Use for |
|---|---|
| `verticalflow` (default) | Flowcharts, architecture, ER, C4, BPMN: anything with a clear top-to-bottom direction |
| `horizontalflow` | Pipelines, timelines, wide processes, BPMN pools that read left to right |
| `verticaltree` | Org charts and strict hierarchies (one parent per node) |
| `horizontaltree` | Mind maps and trees that grow to the right |
| `radialtree` | A tree with one central root and branches around it |
| `organic` | Undirected networks and clusters with no natural direction |
| `stress` | Dense graphs where edge length should reflect distance |
| `circle` | Rings, cycles and small graphs where every node is equal |

Graphs with cycles or several parents per node need a flow layout, not a tree layout.

Sequence diagrams are not auto-laid out well by flow algorithms: place lifelines in a row and messages by y order yourself, then check.

## Pins

- Cells with `pinned: true` never move during `layout`. They are the user's hand placement.
- To protect a cell the user placed by hand, apply `pin` with `pinned: true`. To release it, `pinned: false`, and only when the user asks.
- Pin an anchor cell before a partial relayout when you want the new cells to fall around it.

## Scope

- Omit `scope` to lay out the whole page. Use it on a new diagram.
- Use `scope` with the ids of the new or changed cells to relayout part of an existing diagram without disturbing the rest.
- After a scoped relayout, take a screenshot: new cells can land on top of untouched ones. Move the new cells, not the old ones.
- Put children of a boundary in `scope` together with their boundary, or lay the boundary out first and the children second.
