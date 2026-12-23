# Swimlane rules

For a process that passes between people, teams or systems: who does which step. Worked example in the Pairdraw repository: `diagrams/pairdraw-swimlane.drawio`.

The content rules of [flowchart.md](flowchart.md) apply too: one start, labeled decisions, every path reaches an end.

## Content

- One lane per role or system that acts, 2 to 5 lanes. The lane of the one who starts the process is on top.
- A step sits in the lane of the one who does it, not of the one who benefits from it.
- Every lane has at least one step. Every edge that crosses a lane border is a handover: keep them few, that is what the reader looks at.
- The end names what is true for every path into it: "Review is done", not "Diagram is done" when one path rejects the diagram.

## Shapes

- Pool: a container node with `shape=swimlane`, `swimlaneCorners=1`, `startSize=0`, `horizontal=0`, `container=1`, `collapsible=0`, `recursiveResize=0`.
- Lane: a child of the pool, as wide as the pool, stacked without gaps. Style: `shape=swimlane`, `swimlaneCorners=1`, `horizontal=0` (title on the left, rotated), `startSize=36`, `fontStyle=1`, `container=1`, `collapsible=0`, `recursiveResize=0`, a light tint as `fillColor` (the title band) and `swimlaneFillColor=#ffffff` (the lane).
- A step is a child of its lane (`parent`), so its `x` and `y` count from the corner of the lane. Edge `points` are in page coordinates.
- Shapes and sizes of the steps: as in a flowchart, but smaller (122 x 54, decisions 122 x 80).

## Layout

- Time runs left to right on one column grid shared by all lanes: 184 px per column for steps 122 px wide. This leaves about 60 px for a label such as "Accept". Two steps that follow each other across lanes share a column, one above the other: this keeps the handover straight and the pool narrow.
- Lanes are about 150 px high, the steps in one row. Shift the row of a lane by about 20 px when the label of an edge between two lanes would land on the lane border.
- Handovers are thick and orange (`strokeColor=#B45F06`, `strokeWidth=2.5`), all other edges thin and grey. Say so in the caption.
- A handover leaves a step at the top or bottom, or leaves its side and turns once into the top or bottom of the next step.
- A loop back runs inside its lane, about 16 px below the lane's top border, with `points` at its corners.
- Do not run `layout` on the page: it does not know the lanes.

## Check

- Each step is in the right lane, in the spec (`parent`) and in the picture.
- No edge label sits on a lane border, and no edge runs along one.
- Free space in a lane while others act is normal here, not a finding.
- Past about 10 columns or 16 steps, split the process into pages.
