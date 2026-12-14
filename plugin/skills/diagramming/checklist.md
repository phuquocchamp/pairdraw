# Self-check checklist

Walk every item against the screenshot and the spec. Report each finding with cell ids.

## General

- Nodes do not overlap each other. Overlap is a problem only between peers (siblings in the same parent). See "Not a problem" below.
- Edges do not cross through unrelated nodes. A crossing between two edges is acceptable when unavoidable; an edge running through a node is not.
- Labels are readable: not clipped, not covered by a shape or an edge, not tiny. Long labels wrap or the shape grows.
- No orphan nodes (no edges at all) unless intended: legends, titles, notes, or boundaries and groups.
- Consistent sizes for nodes of the same role, even spacing, aligned rows and columns.
- The direction of flow is clear (top to bottom or left to right) and the same everywhere. Edges do not run backwards without a reason.
- Each part (lane, OU, account group, concern) has its own light fill, and the same concern keeps the same color across the diagrams of a set.
- The diagram is dense: no boundary has a large empty band, corner or bottom, and no column is far from the cells it connects to. Shrink boundaries to their children plus 20 to 30 px.
- There is a title block (system name, then key qualities). When there is more than one flow, each flow has one arrow color, its own series of step badges in that color (numbers or letters, not inside the edge label), and a legend chip names it. No badge covers a node, a label or a border.
- The diagram is centered on its drawio page area. drawio tiles pages of 850 x 1100 from (0, 0), so the area is the smallest grid of whole pages that holds the content. Move every top-level cell (and the bend points of top-level edges) by the same offset so the left and right margins match, and the top and bottom margins match. Cells inside a container move with it.
- A title or a legend exists when the diagram needs one: several colors, line styles or icons whose meaning is not obvious.
- Pinned (user) cells are untouched: same position and size as before your patch.
- Every edge has a source and a target that exist. Edge labels sit near their edge.

## Not a problem

Do not report or "fix" these:

- Nesting inside a boundary: a node inside a cloud region, VPC, availability zone or subnet; a node inside a swimlane or pool; a C4 system or container boundary; any group or container. A child lying inside its parent is not an overlap.
- Boundaries that overlap each other on purpose, for example an availability zone column crossing a subnet row, or a swimlane crossing a phase band. Check that each child sits in the right boundary, not that boundaries are disjoint.
- Edges that cross a boundary border. Traffic between a subnet and the outside has to cross it.
- A boundary with some free space around its children. Only a large empty band, corner or bottom is a problem (see "dense" above).

## Fidelity to the request

Only when you have the user's request: every entity and flow the user named is present, and nothing important is invented. Say so in `add_note` when you had to guess.
