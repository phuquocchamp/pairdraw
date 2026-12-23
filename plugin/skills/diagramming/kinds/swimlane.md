# Swimlane rules

For a process that passes between people, teams or systems: who does which step. Worked example in the Pairdraw repository: `diagrams/pairdraw-swimlane.drawio`.

The content rules of [flowchart.md](flowchart.md) apply too: one start, labeled decisions, every path reaches an end.

## Content

- One lane per role or system that acts, 2 to 5 lanes. The lane of the one who starts the process is on top.
- A step sits in the lane of the one who does it, not of the one who benefits from it.
- Order the lanes so that the two that hand over most are neighbors: a long arrow through a lane that is not involved is the most common flaw.
- Work that runs in parallel leaves its step by a second edge from the bottom of the step, with the label "in parallel". It is not an answer of a decision.
- Every lane has at least one step. Every edge that crosses a lane border is a handover: keep them few, that is what the reader looks at.
- The end names what is true for every path into it: "Review is done", not "Diagram is done" when one path rejects the diagram.

## Shapes

- Pool: a container node with `shape=swimlane`, `swimlaneCorners=1`, `startSize=0`, `horizontal=0`, `container=1`, `collapsible=0`, `recursiveResize=0`.
- Lane: a child of the pool, as wide as the pool, stacked without gaps. Style: `shape=swimlane`, `swimlaneCorners=1`, `horizontal=0` (title on the left, rotated), `startSize=36`, `fontStyle=1`, `container=1`, `collapsible=0`, `recursiveResize=0`, a light tint as `fillColor` (the title band, one tint per lane: blue `#E8F1FB`, green `#EAF5E4`, violet `#F1ECFB`, amber `#FFF4E0`) and `swimlaneFillColor=#ffffff` (the lane).
- A step is a child of its lane (`parent`), so its `x` and `y` count from the corner of the lane. Edge `points` are in page coordinates.
- Shapes and sizes of the steps: as in a flowchart, but smaller (122 x 54, decisions 122 x 80).

## Layout

- Time runs left to right on one column grid shared by all lanes: 184 px per column for steps 122 px wide. This leaves about 60 px for a label such as "Accept". Two steps that follow each other across lanes share a column, one above the other: this keeps the handover straight and the pool narrow.
- Lanes are about 150 px high, the steps in one row. A lane with one or two steps and no decision is 110 px high. A lane whose decision has an early end gets a second row (250 px): the end sits below its decision or to its right, never to its left. Shift the row of a lane by about 20 px when the label of an edge between two lanes would land on the lane border.
- One thing stands out. With up to about 5 handovers, make them orange (`strokeColor=#B45F06`, `strokeWidth=2.5`) and all other edges grey (`#5B6472`, 1.5). With more, handovers are the normal case: color the main path from start to the good end instead (`#1D5FD1`, 2) and keep everything else grey. When two paths reach the good end, the shorter one is the main path. Say it in the caption.
- A handover leaves a step at the top or bottom, or leaves its side and turns once into the top or bottom of the next step.
- A loop back runs inside its lane, about 16 px below the lane's top border, with `points` at its corners. A loop between lanes has its own line down to the last pixel: it enters the step on another side than the normal path.
- Do not run `layout` on the page: it does not know the lanes.

## Check

- Each step is in the right lane, in the spec (`parent`) and in the picture.
- No edge label sits on a lane border, and no edge runs along one.
- Free space in a lane while others act is normal here, not a finding.
- Past about 10 columns or 16 steps, split the process into pages.

## References

- [Figma: what is a swimlane diagram?](https://www.figma.com/resource-library/what-is-a-swimlane-diagram/): one tint per lane
