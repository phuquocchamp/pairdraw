# ERD rules

For database schemas and data models drawn as tables with columns (crow's foot notation).

## Shapes

- A table is a container node. Its label is the table name. Style:
  `shape=swimlane`, `childLayout=stackLayout`, `horizontal=1`, `startSize=30`, `horizontalStack=0`, `resizeParent=1`, `resizeParentMax=0`, `resizeLast=0`, `collapsible=0`, `marginBottom=0`, `fontStyle=1`, `html=1`, plus `fillColor` and `strokeColor`.
- A column is one child node of its table (`parent` = the table id), 30 px high, as wide as the table, at `y` = 30 + 30 x its index. Style:
  `shape=text`, `align=left`, `verticalAlign=middle`, `spacingLeft=8`, `points=[[0,0.5],[1,0.5]]`, `portConstraint=eastwest`, `strokeColor=none`, `fillColor=none`, `html=1`. The `points` and `portConstraint` keys let edges attach to the left or right side of the row.
- Set the table height to 30 + 30 x the number of columns. The table does not shrink to its rows after a patch.
- Ids: the table id is the table name (`orders`), a column id is `table.column` (`orders.user_id`). Edge ids name the key (`fk_orders_users`).
- Column label: `name: type`, with `PK` or `FK` in front for keys (`PK id: uuid`, `FK user_id: uuid`). Put the primary key first and make its row bold (`fontStyle=1`).

## Relationships

- An edge goes from the FK column row to the PK column row it references, never from table to table.
- Style: `edgeStyle=entityRelationEdgeStyle`, `startFill=0`, `endFill=0`, `html=1`, and one cardinality marker at each end: `startArrow` on the FK side, `endArrow` on the PK side.
- Markers: `ERmandOne` (exactly one), `ERzeroToOne` (zero or one), `ERoneToMany` (one or more), `ERzeroToMany` (zero or more), `ERmany` (many).
- Usual foreign key: `startArrow=ERzeroToMany`, `endArrow=ERmandOne`. A nullable FK: `endArrow=ERzeroToOne`. A one-to-one: `ERmandOne` or `ERzeroToOne` at both ends.
- No edge label unless the meaning is not clear from the column names; then a short verb ("owns").

## Correctness

- Every table has a primary key.
- Every FK column points to a PK column that exists. No dangling references.
- Many-to-many goes through a join table with two FK columns (and a composite PK or its own id).
- Every column shows its type.
- One naming convention for the whole schema: singular or plural table names, snake_case or camelCase.
- No orphan tables unless the user asked for them.

## Layout

- `horizontalflow` keeps the columns inside their tables and puts a referencing table left of the table it references. It leaves only about 25 px between tables, too tight for the markers: afterwards move the tables apart so there are at least 80 px between them, and align their tops.
- Place large schemas by hand: the central table (often `users` or `orders`) in the middle, the tables that reference it around it, one domain per column.
- Color by domain with the table `fillColor` and a darker `strokeColor` (the palette of architecture.md works: one tint per domain). Name the domains in a legend when there are more than two.
- Every edge leaves and enters on the side of the row that faces the other table. When an edge runs through another table, move the tables, not the edge.
