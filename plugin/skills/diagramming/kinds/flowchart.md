# Flowchart rules

For the steps and decisions of one process or algorithm. When it matters who does each step, use [swimlane.md](swimlane.md). Worked example in the Pairdraw repository: `diagrams/pairdraw-flowchart.drawio`.

## Content

- Budget: about 18 shapes in one column with side exits. This replaces the general budget.
- Exactly one start and at least one end. Every path reaches an end, and every loop has a way out.
- Steps are short verb phrases ("Start a daemon"). Decisions are questions ("Connected?"). Ask one positive thing, so that Yes is the good answer ("Within 30 days?", not "Older than 30 days?"); put a compound condition in brackets after it ("Start needed? (no live lock)").
- Every edge out of a decision has a label (Yes, No, or the condition), and the labels cover every case.
- When you draw code, take each condition from the code, and name the function in the title.

## Shapes

- Start and end: `rounded` with `arcSize=50`, 190 x 48. Grey for start (`#F3F4F6`, stroke `#8A94A6`), light green for success only (`#E3F4E5`, `#2E8B57`), light red for a failure end (`#FCE8E6`, `#C0392B`), grey for an end that is neither ("End: in manual review"). Say what comes out: "End: return the socket".
- Step: `rounded` with `arcSize=8`, `absoluteArcSize=1`, 190 x 48, white with stroke `#5B6472`.
- Decision: `rhombus`, 210 x 96, light blue (`#E8F1FB`, `#7A9CC6`): its outline is paler than the main path. Its text has only about half of the width: two short lines at most.
- Same size for the same role, and one width for the whole side column.

## Layout

- The main path runs straight down one column with shared centers. Side steps and ends sit in a second column on the right, level with their decision.
- Keep one side for one answer on the whole page: Yes goes down the main path, No goes right (or the other way round, when the good answer is an early exit). For a neutral question ("Is it an image?") the case with more steps goes down. A decision in the side column sends its good answer back to the main column, and its other answer further right or down.
- Give each exit its own end, level with its decision, and say why ("End: rejected, too late"). This is better than long lines from several decisions into one end.
- The main path is the focal point: `strokeColor=#1D5FD1`, `strokeWidth=2`. All other edges are grey (`#5B6472`), 1.5.
- Two edges into one node use different sides (top and right), each with its own arrow head.
- Leave at least 38 px between shapes, and 60 px where an edge has a label.
- A loop back runs in its own lane on the free side, at least 30 px from the shapes, with `points` at its two corners, and enters the side of the step it repeats.
- `verticalflow` is a good start for a chart with many branches. For one main path with side exits, set the coordinates yourself.
- Edges: `edgeStyle=orthogonalEdgeStyle`, `rounded=1`, `strokeWidth=1.5`, `endArrow=block`, `endSize=6`, `labelBackgroundColor=#ffffff`, with fixed ports (`exitX`, `exitY`, `entryX`, `entryY`).

## Check

- Follow every path with your finger from start to end, the loops included.
- No two edges share a segment.

## References

- [Storytelling with Data: what is a flowchart?](https://www.storytellingwithdata.com/blog/what-is-a-flowchart): push borders and arrows back, use color sparingly
- [Contentful: how to design technical flowcharts](https://www.contentful.com/blog/how-to-design-technical-flowcharts/): every step and no extras, one color per answer
