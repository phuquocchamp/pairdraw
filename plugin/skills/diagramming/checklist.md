# Self-check checklist

Walk every item against the screenshot and the spec. Report each finding with cell ids.

## General

- Nodes do not overlap each other. Overlap is a problem only between peers (siblings in the same parent). See "Not a problem" below.
- Edges do not cross through unrelated nodes. A crossing between two edges is acceptable when unavoidable; an edge running through a node is not.
- Labels are readable: not clipped, not covered by a shape or an edge, not tiny. Long labels wrap or the shape grows.
- No orphan nodes (no edges at all) unless intended: legends, titles, notes, or boundaries and groups.
- Consistent sizes for nodes of the same role, even spacing, aligned rows and columns.
- The direction of flow is clear (top to bottom or left to right) and the same everywhere. Edges do not run backwards without a reason.
- A title or a legend exists when the diagram needs one: several colors, line styles or icons whose meaning is not obvious.
- Pinned (user) cells are untouched: same position and size as before your patch.
- Every edge has a source and a target that exist. Edge labels sit near their edge.

## Not a problem

Do not report or "fix" these:

- Nesting inside a boundary: a node inside a cloud region, VPC, availability zone or subnet; a node inside a swimlane or pool; a C4 system or container boundary; any group or container. A child lying inside its parent is not an overlap.
- Boundaries that overlap each other on purpose, for example an availability zone column crossing a subnet row, or a swimlane crossing a phase band. Check that each child sits in the right boundary, not that boundaries are disjoint.
- Edges that cross a boundary border. Traffic between a subnet and the outside has to cross it.
- A large boundary that is mostly empty space.

## Fidelity to the request

Only when you have the user's request: every entity and flow the user named is present, and nothing important is invented. Say so in `add_note` when you had to guess.
