---
name: diagramming
description: Create or change draw.io diagrams with the diagent MCP tools. Use when the user asks for a flowchart, sequence, ER, C4, architecture or BPMN diagram, or to edit a .drawio file.
---

# Diagramming workflow

1. Read: call get_diagram for an existing file. Never open the XML.
2. Plan: write the spec (nodes with stable ids, edges, labels) before calling a tool. For the diagram kind see `kinds/` (for example `kinds/flowchart.md`).
3. Patch: patch_diagram for new files (it creates the file) and for changes. Use the layout op instead of guessing coordinates.
4. Check: read the issues in the result. Fix every error; justify or fix warnings.
5. Look: take a screenshot and compare it with the request.
6. Report: list what you drew and any warnings you left.

## Layout algorithms

The `layout` op takes an `algorithm`. Omit `scope` to lay out the whole page. Pinned cells never move.

| algorithm | Use for |
|---|---|
| `verticalflow` (default) | Flowcharts, architecture, anything with a clear top-to-bottom direction |
| `horizontalflow` | Pipelines and timelines that read left to right |
| `verticaltree` | Org charts and strict hierarchies (one parent per node) |
| `horizontaltree` | Mind maps and trees that grow to the right |
| `radialtree` | A tree with one central root and branches around it |
| `organic` | Undirected networks and clusters with no natural direction |
| `stress` | Dense graphs where edge length should reflect distance |
| `circle` | Rings, cycles and small graphs where every node is equal |

Graphs with cycles or several parents per node need a flow layout, not a tree layout.
