# Self-check checklist

Walk every item against the screenshot and the spec. Report each finding with cell ids.

## General

- Nodes do not overlap each other. Overlap is a problem only between peers (siblings in the same parent). See "Not a problem" below.
- Edges do not cross through unrelated nodes. A crossing between two edges is acceptable when unavoidable; an edge running through a node is not.
- Labels are readable: not clipped, not covered by a shape or an edge, not tiny. Long labels wrap or the shape grows.
- Text reads as written by a person, not generated. In every label, title, caption, legend and note: no em dash (—), en dash (–), ` -- ` or middle dot (·) as a separator. Use a comma, a colon, ` | `, parentheses or a line break. A hyphen inside a word ("multi-AZ") or a range ("0-12") is fine. No emoji, no filler words ("seamless", "robust", "powerful", "leverages"), no Title Case On Every Word: labels are short and in sentence case unless a name requires otherwise.
- No orphan nodes (no edges at all) unless intended: legends, titles, notes, or boundaries and groups.
- Consistent sizes for nodes of the same role, even spacing, aligned rows and columns.
- The direction of flow is clear (top to bottom or left to right) and the same everywhere. Edges do not run backwards without a reason.
- The diagram is dense: no boundary has a large empty band, corner or bottom, and no column is far from the cells it connects to. Shrink boundaries to their children plus 20 to 30 px.
- The diagram is centered on its drawio page area. drawio tiles pages of 850 x 1100 from (0, 0), so the area is the smallest grid of whole pages that holds the content. Move every top-level cell (and the bend points of top-level edges) by the same offset so the left and right margins match, and the top and bottom margins match. Cells inside a container move with it.
- A title or a legend exists when the diagram needs one: several colors, line styles or icons whose meaning is not obvious.
- The rules of the kind file are met (see the kinds table in SKILL.md), when the kind has one.
- Less is more. Before you call the diagram done, ask four questions and act on the answers: which node can go without losing the point, which two nodes can merge, which edge can go, which label or badge can go.
- One focal point: at most one or two flows carry color and step badges; the rest stays grey (see architecture.md).
- Complexity budget: count logical nodes (components and tables, not text, badges, legends or boundaries). Past about 12 logical nodes or 15 edges on one page (a kind file can set its own budget), split the diagram into pages (one view each) or say in `add_note` why it stays on one page.
- Pinned (user) cells are untouched: same position and size as before your patch.
- Every edge has a source and a target that exist. Edge labels sit near their edge.

## Not a problem

Do not report or "fix" these:

- Nesting inside a boundary: a node inside a cloud region, VPC, availability zone or subnet; a node inside a swimlane or pool; a C4 system or container boundary; any group or container. A child lying inside its parent is not an overlap.
- Boundaries that overlap each other on purpose, for example an availability zone column crossing a subnet row, or a swimlane crossing a phase band. Check that each child sits in the right boundary, not that boundaries are disjoint.
- Edges that cross a boundary border. Traffic between a subnet and the outside has to cross it.
- Column rows of a table (ERD) without edges of their own. Only the table counts for the orphan rule.
- A boundary with some free space around its children. Only a large empty band, corner or bottom is a problem (see "dense" above).
- A frame around the whole page (C4): it is a backdrop. Free space in it is not an empty band; only uneven margins are a finding.

## Fidelity to the request

Only when you have the user's request: every entity and flow the user named is present, and nothing important is invented. Say so in `add_note` when you had to guess.
