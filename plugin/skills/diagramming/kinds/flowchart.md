# Flowchart rules

For the steps and decisions of one process or algorithm. When it matters who does each step, use [swimlane.md](swimlane.md). Worked example in the Pairdraw repository: `diagrams/pairdraw-flowchart.drawio`.

## Content

- Exactly one start and at least one end. Every path reaches an end, and every loop has a way out.
- Steps are short verb phrases ("Start a daemon"). Decisions are questions ("Connected?"). Ask one positive thing; put a compound condition in brackets after it ("Start needed? (no live lock)").
- Every edge out of a decision has a label (Yes, No, or the condition), and the labels cover every case.
- When you draw code, take each condition from the code, and name the function in the title.

## Shapes

- Start and end: `rounded` with `arcSize=50`, 190 x 48. Grey for start, light green for success only, light red for a failure end. Say what comes out: "End: return the socket".
- Step: `rect`, 190 x 48, white.
- Decision: `rhombus`, 210 x 96, light blue. Its text has only about half of the width: two short lines at most.
- Same size for the same role, and one width for the whole side column.

## Layout

- The main path runs straight down one column with shared centers. Side steps and ends sit in a second column on the right, level with their decision.
- Keep one side for one answer: here No goes down and Yes goes right. A decision may break this only to keep the main path straight.
- Leave at least 38 px between shapes, and 60 px where an edge has a label.
- A loop back runs in its own lane on the free side, at least 30 px from the shapes, with `points` at its two corners, and enters the side of the step it repeats.
- `verticalflow` is a good start for a chart with many branches. For one main path with side exits, set the coordinates yourself.
- Edges: `edgeStyle=orthogonalEdgeStyle`, `rounded=1`, `strokeWidth=1.5`, `endArrow=block`, `endSize=6`, `labelBackgroundColor=#ffffff`, with fixed ports (`exitX`, `exitY`, `entryX`, `entryY`).

## Check

- Follow every path with your finger from start to end, the loops included.
- No two edges share a segment, except where they join on purpose.
