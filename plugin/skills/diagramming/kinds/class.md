# Class diagram rules

For types and how they depend on each other: a domain model, an interface and its implementations. For database tables use [erd.md](erd.md). Worked example in the Pairdraw repository: `diagrams/pairdraw-class.drawio`.

## Content

- Read the types from the code: names, members, visibility, `extends` and `implements`. Name the source files in the caption.
- An interface shows all of its members: readers take it as complete. A class shows only the members that explain the design, and the caption says so. Leave out getters, constructors and private helpers.
- Mark a class that exists only for tests in its head ("FakeEngine\n(tests only)"). Give every operation its return type, or none.
- Draw only relationships that exist. In a structurally typed language (TypeScript, Go) a class can match an interface without naming it: draw that as "implements" only when the code uses it that way. A factory that returns a wrapper object is its own box, not the class it wraps.
- Budget: about 10 classes per page. Past it, one page per module.

## Shapes

- Class: a container node. Style: `shape=swimlane`, `swimlaneCorners=1`, `fontStyle=1`, `startSize=28`, `childLayout=stackLayout`, `horizontal=1`, `horizontalStack=0`, `resizeParent=1`, `resizeParentMax=0`, `resizeLast=0`, `collapsible=0`, `marginBottom=0`, `swimlaneFillColor=#ffffff`.
- Interface or abstract class: the same with the label `«interface»\nName`, `startSize=40`, `fontStyle=3` (bold italic) and a light blue `fillColor`.
- Member: a `text` child of the class, 22 px high, as wide as the class. Style: `align=left`, `verticalAlign=middle`, `spacingLeft=6`, `spacingRight=4`, `overflow=hidden`, `strokeColor=none`, `fillColor=none`, `points=[[0,0.5],[1,0.5]]`, `portConstraint=eastwest`, `rotatable=0`.
- Divider between attributes and operations: a child with `shape=line`, `strokeColor=inherit`, `points=[]`, 8 px high. Leave it out when one of the two parts is empty.
- Class height = `startSize` + 22 x members + 8 for the divider. Width: fit the longest member (about 6.2 px per character plus 12), because `overflow=hidden` clips it.
- Member text: `+` public, `-` private, `#` protected, then `name: type` or `name(params): type`.
- Ids: the class id is its name (`EngineApi`), a member is `Class.member`.

## Relationships

| Meaning | Line | Marker |
|---|---|---|
| Inherits (extends) | solid | `endArrow=block`, `endFill=0`, `endSize=12` at the parent |
| Implements | `dashed=1` | the same, at the interface |
| Has a reference to | solid | `endArrow=open` |
| Has, shared part (aggregation) | solid | `startArrow=diamondThin`, `startFill=0`, `startSize=14` at the whole |
| Owns, part dies with it (composition) | solid | the same with `startFill=1` |
| Uses (parameter, return type) | `dashed=1` | `endArrow=open`, label "uses" |

- Edges go from class to class, not from member to member.
- When the multiplicity matters, put it in the edge label with the role: "sync 0..1". An edge has one label.

## Layout

- Parents and interfaces on top, what implements them below, what they use at the sides.
- Edges to the same parent share one trunk: the same `entryX`, `entryY` and the same level of `points` about 40 px below the parent. They read as one tree.
- Leave 120 px between columns, so that a label fits, and 75 px between rows.
- `edgeStyle=orthogonalEdgeStyle`, `rounded=0`, `strokeWidth=1.25`.

## Check

- Compare every member and every relationship with the code once more.
- The hollow triangle touches the parent, not the child.
- No member is clipped. Member rows without edges are not orphans.
