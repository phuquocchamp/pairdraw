# Sequence diagram rules

For who calls whom, in what order: an API call, a login, a payment, a webhook, a retry. Worked example in the Pairdraw repository: `diagrams/pairdraw-sequence.drawio`.

## Content

- One scenario per page. Name it in the title. The error path goes in an `alt` frame, or on its own page when it is long.
- Read the order from the code or the spec, never from memory. In the caption, name what you left out.
- One lifeline per participant, the initiator on the far left, the others in the order they first take part. Every participant has at least one message.
- Every sync call gets a reply, unless the caption says that those replies are left out.
- Budget: about 7 lifelines and 20 messages. This replaces the general node and edge budget. Past it, split the page.

## Shapes

No `layout` op works for this kind: compute every coordinate yourself. Pick a row height (36 px) and give each message a row; its y is `top + row * 36`.

- Lifeline: a node 130 px wide, as tall as the whole diagram, all with the same y and height, 180 px from center to center (more when labels are long). Style: `shape=umlLifeline`, `perimeter=lifelinePerimeter`, `size=44` (height of the head), `container=1`, `dropTarget=0`, `collapsible=0`, `recursiveResize=0`, `outlineConnect=0`, `portConstraint=eastwest`.
- Activation bar: a child of its lifeline (`parent`), 10 px wide, at `x` = half the lifeline width minus 5; its `y` counts from the top of the lifeline. Style: `perimeter=orthogonalPerimeter`, `outlineConnect=0`, `portConstraint=eastwest`, white fill. It starts at the call and ends at the reply. An async message gets a short bar (about 14 px), so that it does not touch the next label.
- Frame (`alt`, `opt`, `loop`): `shape=umlFrame`, `width=44`, `height=22`, `pointerEvents=0`, the label is the operator. Add it before the lifelines so it lies behind them. It encloses all of its messages.
- Guard: a bold text node in square brackets (`[an op fails]`), short enough to end before the next lifeline. Leave one free row for it.
- `else` divider: a node with `shape=line`, `dashed=1`, 10 px high, as wide as the frame. A bar that is still active from before the frame starts again at the divider.

## Messages

- A message is an edge from bar to bar, never from lifeline to lifeline.
- To make it level, compute `exitY` and `entryY` from the same page y: `(y - bar top) / bar height`, for each bar. Set `exitX=1`, `entryX=0` to go right, `exitX=0`, `entryX=1` to go left, plus `exitPerimeter=0`, `entryPerimeter=0` and `edgeStyle=none`.
- Label: `1. verb or operation`, numbered in time order. `verticalAlign=bottom` puts it above the line, `labelBackgroundColor=#ffffff` keeps a lifeline from striking through it.
- Sync call: solid, `endArrow=block`, `endFill=1`. Reply: `dashed=1`, `endArrow=open`. Async: solid, `endArrow=open`. Explain the three in the caption.
- Error replies and the guard of the error branch are red (`#B3261E`, line and text), and the caption says so.
- Labels are plain verbs ("take the diff"), not internal function names, unless the reader works in that code.

## Check

- Every message line is level, and the numbers rise from top to bottom.
- No bar without a message, no label on a bar, no guard on a lifeline.
- A message that passes an unrelated lifeline or bar is normal here, not a finding.
