# Class diagram rules

For types and how they depend on each other: a domain model, an interface and its implementations. For database tables use [erd.md](erd.md). Worked example in the Pairdraw repository: `diagrams/pairdraw-class.drawio`.

## Content

- Read the types from the code: names, members, visibility, `extends` and `implements`. Name the source files in the caption.
- An interface shows all of its members: readers take it as complete. A class shows only the members that explain the design, and the caption says so. Leave out getters, constructors and private helpers.
- Mark a class that exists only for tests in its head ("FakeEngine\n(tests only)"). Give every operation its return type, or none.
- Draw only relationships that exist. In a structurally typed language (TypeScript, Go) a class can match an interface without naming it: draw that as "implements" only when the code uses it that way. A factory that returns a wrapper object is its own box, not the class it wraps.
- Budget: about 12 classes per page. This replaces the general budget. Past it, one page per module.

## Shapes

- Class: a container node. Style: `shape=swimlane`, `swimlaneCorners=1`, `fontStyle=1`, `startSize=28`, `childLayout=stackLayout`, `horizontal=1`, `horizontalStack=0`, `resizeParent=1`, `resizeParentMax=0`, `resizeLast=0`, `collapsible=0`, `marginBottom=0`, `swimlaneFillColor=#ffffff`.
- Interface: the same with the label `«interface»\nName`, `startSize=40`, `fontStyle=3` (bold italic) and a light blue `fillColor` (`#DFEAFF`). Abstract class: the same with `«abstract»` and a violet `fillColor` (`#F1ECFB`), so that the two differ. Enum: `«enum»\nName`, `fontStyle=1`, grey (`#EEF1F5`), one row per value without a sign.
- A class without members to show is a head only, 40 px high.
- Keep `html=1` on every cell: with `html=0`, `Promise<T>` is shown as `Promise&lt;T&gt;`.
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
| Has, shared part (aggregation) | solid | `endArrow=open`, `startArrow=diamondThin`, `startFill=0`, `startSize=14` at the whole |
| Owns, part dies with it (composition) | solid | the same with `startFill=1` |
| Uses (parameter, return type) | `dashed=1` | `endArrow=open`, label "uses" |

- Edges go from class to class, not from member to member.
- A field that is drawn as an edge has no row, and a field with a row has no edge. Enum fields are rows.
- The class the page is about (the service that others would call) has a filled head: `fillColor=#1D4FB8`, `fontColor=#FFFFFF`. Only one.
- Leave out "uses" edges to a type that is already connected in another way: the signature says it.
- When the multiplicity matters, put it in the edge label with the role: "sync 0..1". An edge has one label.

## Layout

- Parents and interfaces on top, what implements them below, what they use at the sides.
- Edges to the same parent share one trunk: the same `entryX`, `entryY` and the same level of `points` about 40 px below the parent. They read as one tree.
- Children with two parents (a base class and an interface): stack the parents in one column, the base class below, and run the dashed tree around it, outside its sides.
- Edge labels stand above a horizontal line (`verticalAlign=bottom`) and right of a vertical one (`align=left`, `spacingLeft=6`).
- Fill the grid: a small value type goes below or beside the class that uses it, not alone in its own column.
- Leave 100 to 140 px between columns, so that a label fits, and 75 px between rows. A wider gap looks like a break.
- `edgeStyle=orthogonalEdgeStyle`, `rounded=0`, `strokeWidth=1.25`.

## Check

- Compare every member and every relationship with the code once more.
- The hollow triangle touches the parent, not the child.
- No member is clipped. Member rows without edges are not orphans.

## References

- [Refactoring Guru: strategy pattern](https://refactoring.guru/design-patterns/strategy): interface beside the class that uses it, implementations below
- [Agile Modeling: class diagram style](https://agilemodeling.com/style/classdiagram.htm): no scaffolding code, strong verbs, common names
