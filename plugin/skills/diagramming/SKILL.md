---
name: diagramming
description: Create, change and self-check draw.io diagrams with the diagent MCP tools (get_diagram, patch_diagram, screenshot, add_note, open_in_editor). Use when the user asks for a flowchart, sequence, ER, C4, AWS architecture or BPMN diagram, or to edit a .drawio file.
---

# Diagramming workflow

Nothing checks your diagram for you. You check your own work with a screenshot and a checklist, then fix what you find.

1. Read: call `get_diagram` for an existing file. Never open the XML.
2. Plan: write the spec (nodes with stable ids, edges, labels, boundaries) before calling a tool. Pick the kind and read its file in `kinds/` (see the table below).
3. Patch: `patch_diagram` in small batches (one group of related nodes and edges, then a `layout` op). A new path creates the file. Read the result of every call.
4. Self-check: follow the loop below.
5. Fix: patch only what the checklist found, then check again. Stop after three rounds and report what is left.
6. Tell the user: `add_note` for what changed, or what needs their decision (an ambiguity, a guess, an unfixed finding).
7. Show: if the user wants to watch, `open_in_editor` returns a one-time link. Give the link to the user; do not open it yourself.

## Self-check loop

1. Call `screenshot` and `get_diagram` for the file.
2. Walk the checklist in [checklist.md](checklist.md) (general rules, and what is NOT a problem) and the file for the kind.
3. For every finding, name the cell ids and the fix. Apply the fixes in one `patch_diagram` call.
4. Repeat from 1 until nothing is left. Do not report the diagram as done before a clean pass.

Use the spec for facts (ids, labels, geometry, parents, pinned flags) and the screenshot for what a human sees (overlap, clipping, crossings).

## Kinds

| Kind | File |
|---|---|
| Flowchart, process | [kinds/flowchart.md](kinds/flowchart.md) |
| Sequence | [kinds/sequence.md](kinds/sequence.md) |
| ER, data model | [kinds/er.md](kinds/er.md) |
| C4 | [kinds/c4.md](kinds/c4.md) |
| AWS architecture | [kinds/aws.md](kinds/aws.md) |
| BPMN | [kinds/bpmn.md](kinds/bpmn.md) |

## Layout and pins

Choose the `layout` algorithm per kind, protect hand-placed cells with `pin`, and relayout only part of a diagram with `scope`. See [layout.md](layout.md).

## Rules

- Give every node a stable, meaningful id. Reuse ids when you change a node.
- Cells with `pinned: true` belong to the user: do not move, resize or delete them. Place new cells around them.
- Prefer `layout` over hand-tuned coordinates. Set geometry only for a deliberate fix.
- If the request is ambiguous, make the smallest reasonable choice and say so with `add_note`.
