---
name: diagramming
description: Create, change and self-check draw.io diagrams with the pairdraw MCP tools (get_diagram, get_selection, get_requests, search_shapes, patch_diagram, edit_pages, screenshot, add_note, export_diagram, list_versions, diff_versions, restore_version, open_in_editor). Use when the user asks for an architecture, AWS, C4, sequence, flowchart, swimlane, class or ERD diagram, or any other diagram, or to edit a .drawio file.
---

# Diagramming workflow

Nothing checks your diagram for you. You check your own work with a screenshot and a checklist, then fix what you find.

1. Read: call `get_diagram` for an existing file. Never open the XML. If the user has the editor open, `get_selection` tells you which cells "this" or "these" means, and `get_requests` returns what they typed on the canvas with Cmd/Ctrl+K.
2. Plan: say in one sentence who reads the diagram, what question it answers, how many views (pages) it needs and what you leave out. Then write the spec (nodes with stable ids, edges, labels, boundaries) before calling a tool. Pick the kind and read its file in `kinds/` when it has one (see the table below). For a vendor icon (AWS, Azure, GCP, Kubernetes, network...), call `search_shapes` and pass the result's `style`, `w` and `h` to `addNode` as they are; never guess a stencil name.
3. Patch: `patch_diagram` in small batches (one group of related nodes and edges, then a `layout` op). A new path creates the file. Read the result of every call.
4. Self-check: follow the loop below.
5. Fix: patch only what the checklist found, then check again. Stop after three rounds and report what is left.
6. Tell the user: `add_note` for what changed, or what needs their decision (an ambiguity, a guess, an unfixed finding). When the work answers a canvas request, pass its id as `request` so the user sees it done. The user reviews each patch in the editor and can reject it.
7. Show: if the user wants to watch, `open_in_editor` returns a one-time link. Give the link to the user; do not open it yourself.

## Self-check loop

1. Call `screenshot` (with `labels: true` when you need to tie what you see to cell ids) and `get_diagram` for the file.
2. Walk the checklist in [checklist.md](checklist.md) (general rules, and what is NOT a problem) and the file for the kind.
3. For every finding, name the cell ids and the fix. Apply the fixes in one `patch_diagram` call.
4. Repeat from 1 until nothing is left. Do not report the diagram as done before a clean pass.

Use the spec for facts (ids, labels, geometry, parents, pinned flags) and the screenshot for what a human sees (overlap, clipping, crossings).

## Kinds

| Kind | File |
|---|---|
| Architecture (any system or cloud) | [kinds/architecture.md](kinds/architecture.md) |
| AWS architecture | [kinds/architecture.md](kinds/architecture.md), then [kinds/aws.md](kinds/aws.md) |
| C4 (context, container, component) | [kinds/c4.md](kinds/c4.md) |
| Sequence: who calls whom, in what order | [kinds/sequence.md](kinds/sequence.md) |
| Flowchart: steps and decisions | [kinds/flowchart.md](kinds/flowchart.md) |
| Swimlane: who does which step | [kinds/swimlane.md](kinds/swimlane.md), with [kinds/flowchart.md](kinds/flowchart.md) |
| Class diagram, types in code | [kinds/class.md](kinds/class.md) |
| ERD, database schema | [kinds/erd.md](kinds/erd.md) |

Other kinds have no file yet: use the general checklist only.

## Look

The kind file decides the exact style. Where it says nothing:

- Light fills with a colored outline and dark text. A dark or strong fill is for one thing on the page: the subject.
- Three levels of text at most: name (bold, 14 px), type or protocol (11 px, grey), description (12 px). A label has one font, so put the other levels in child `text` nodes (see the card in [kinds/c4.md](kinds/c4.md)).
- One color, one meaning, on every page of the file, and named in the key or the caption. Red is for errors and rejections only (colors of vendor icons do not count).
- Straight edges first. Move a node before you add a bend.
- Same width, same left edge and same gap for nodes of the same role.
- Title at the top left, the key or caption right below it, unless the kind file gives the key another place. A caption that explains numbered steps goes under the diagram, one text node per flow, side by side, one step per line, with the name of the flow as a separate bold text above it. Never one long line.

### Labels

- A line break in a label is `\n`. `<br>` is printed as text.
- An edge label sits at the middle of its line. To put it beside the line instead, set `labelBackgroundColor=none` and, on a horizontal line, `verticalAlign=bottom` (above) or `verticalAlign=top` (below); on a vertical line, `align=left` with `spacingLeft=8` (right of it). Use one way for all short labels of a page.
- On a line that is long or has a bend, the middle is far from where the reader looks. Leave the edge without a label and put a small `text` node (no fill, 11 px) beside the start of the line: the "No" stands next to its decision.
- Keep a straight stretch of at least 60 px for a label, 90 px for a label with a badge. Parallel lines run at least 24 px apart.

### Backgrounds

Two kinds of panel can lie behind the nodes. Both are paler than every node on them, and a label on a line has the `labelBackgroundColor` of the panel behind it.

- Frame: one plain panel around the whole page, title and key included. A C4 page always has one (style and steps in [kinds/c4.md](kinds/c4.md)). On other kinds draw it only when the user asks.
- Group panel: a light tint with a name at the top left, behind nodes that belong together. No name, no panel. At most 4 tints on a page, 24 px of free space inside, no line over the name.

| Kind | Group panel |
|---|---|
| Architecture, ERD, swimlane, AWS | In their kind file already: zones, areas, lanes, network layers. Add no other. |
| Flowchart | A phase ("Check", "Process"), when a long flow has two or more |
| Sequence | A horizontal band for a phase, when there are two or more |
| Class | A package or module, when there are two or more |
| C4 | None: the boundary does this |

Add panels before the nodes: later nodes are drawn on top.

## Pages

A file can hold several pages (the tabs at the bottom of the editor). `get_diagram` lists them with id and name.

- `edit_pages` adds, renames, removes, duplicates and reorders pages: ops `addPage`, `renamePage`, `removePage`, `duplicatePage`, `movePage`. All ops of one call apply or none do. It returns every page in order with its id.
- Then pass the page id (or its name, when unique) as `page` to `patch_diagram`, `screenshot` and `export_diagram`. Without `page` they work on the first page.
- `get_selection` returns the page the user is looking at: use it when they say "this page".
- `open_in_editor` takes `page` to open the link on that page; `export_diagram` with `allPages: true` writes one file per page.
- A new file starts with a page named "Page-1": rename it to what it shows. `duplicatePage` gives the copied cells new ids; when the ids must match across pages, use `addPage` and add the cells again.
- One view per page: for example a C4 context, container and component view, or one page per sequence. Ask before removing a page you did not create.

## Layout and pins

Choose the `layout` algorithm per kind, protect hand-placed cells with `pin`, and relayout only part of a diagram with `scope`. See [layout.md](layout.md).

## History and export

- Every change to the file is kept as a version. `list_versions` shows them with their author (agent, tab = the user, external, restore); `diff_versions` says what changed between two of them by cell id; `restore_version` puts one back (as a new version). Ask the user before restoring over their edits.
- `export_diagram` writes one page (or with `allPages: true` every page, one numbered file each) to SVG (editable, the diagram is embedded), PNG or PDF next to the file or at an absolute `out` path.

## Rules

- Give every node a stable, meaningful id. Reuse ids when you change a node.
- Cells with `pinned: true` belong to the user: do not move, resize or delete them. Place new cells around them.
- Prefer `layout` over hand-tuned coordinates. Set geometry only for a deliberate fix, or when the kind file gives a fixed grid (C4 and AWS do: no `layout` op there).
- If the request is ambiguous, make the smallest reasonable choice and say so with `add_note`.
