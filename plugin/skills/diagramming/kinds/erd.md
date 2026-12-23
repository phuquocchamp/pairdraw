# ERD rules

For database schemas and data models drawn as tables with columns (crow's foot notation).

## Source of truth

- Read the schema from the database catalog or the migrations: tables, column types, nullability, primary, unique and foreign keys. Never take it from an older diagram.
- After drawing, compare `get_diagram` with the schema: every table, every column, every foreign key. Name what you left out on purpose in the caption.

## Shapes

Use the drawio **List** component (General library) for every table, with its default look (white, black border, centered title, collapse button) and one change: the table name is bold, so that it stands out from the key rows. Do not recolor tables; the domain color goes on the area behind them (see "Areas").

- A table is a container node. Its label is the table name. Style:
  `shape=swimlane`, `swimlaneCorners=1`, `fontStyle=1`, `fontSize=14`, `childLayout=stackLayout`, `horizontal=1`, `startSize=30`, `horizontalStack=0`, `resizeParent=1`, `resizeParentMax=0`, `resizeLast=0`, `collapsible=1`, `marginBottom=0`, `whiteSpace=wrap`, `html=1`, plus `swimlaneFillColor=default` so the rows stay white on a tinted area.
- A column is one child node of its table (`parent` = the table id), 30 px high, as wide as the table, at `x` = 0, `y` = 30 + 30 x its index. Style:
  `shape=text`, `strokeColor=none`, `fillColor=none`, `align=left`, `verticalAlign=middle`, `spacingLeft=4`, `spacingRight=4`, `overflow=hidden`, `points=[[0,0.5],[1,0.5]]`, `portConstraint=eastwest`, `rotatable=0`, `whiteSpace=wrap`, `html=1`. The `points` and `portConstraint` keys let edges attach to the left or right side of the row.
- Set the table height to 30 + 30 x the number of columns. The table does not shrink to its rows after a patch.
- Give all tables of a page the same width, wide enough for the longest row (about 235 to 300 px). `overflow=hidden` clips a longer label.
- Ids: the table id is the table name (`orders`), a column id is `table.column` (`orders.user_id`). Edge ids name the table and the key column (`fk_orders_user_id`), so two keys to the same table stay distinct.
- Column label: `name: type`, with `PK`, `FK` or `PK FK` in front for keys (`PK id: uuid`, `FK user_id: uuid`). Add `?` after the type of a nullable column and explain it in the caption. Put `UQ` in front of a column with its own unique constraint, and name unique pairs in the caption. Shorten long type names (`timestamptz`).
- Put the primary key rows first and make them bold (`fontStyle=1`), every column of a composite key included.
- A stub (a table detailed on another page, or owned by another system such as `auth.users`) is the same component with `dashed=1` and only its primary key row.

## Relationships

- An edge goes from the FK column row to the PK column row it references, never from table to table.
- Style: `edgeStyle=orthogonalEdgeStyle`, `rounded=1`, `strokeColor=#4d4d4d`, `strokeWidth=1.25`, `startFill=0`, `endFill=0`, `startSize=9`, `endSize=9`, `html=1`, and one cardinality marker at each end: `startArrow` on the FK side, `endArrow` on the PK side.
- Markers: `ERmandOne` (exactly one), `ERzeroToOne` (zero or one), `ERoneToMany` (one or more), `ERzeroToMany` (zero or more), `ERmany` (many).
- Usual foreign key: `startArrow=ERzeroToMany`, `endArrow=ERmandOne`. A nullable FK: `endArrow=ERzeroToOne`.
- One-to-one: `startArrow=ERzeroToOne`, only when the FK column alone is the primary key or has its own unique constraint. One column of a composite key is still many.
- No edge label unless the meaning is not clear from the column names; then a short verb ("owns").

## Routing

- Set the side with `exitX`/`entryX` (0 left, 1 right) and `exitY=0.5`/`entryY=0.5`, and turn in the channel between two columns of tables with `points`.
- Edges to the same PK share one vertical lane, so ten references read as one trunk with branches. Edges to different PKs get different lanes, at least 16 px apart.
- When required and nullable FKs reach the same PK on the same side, their end markers differ and would overlap: use `entryY=0.25` for the required ones and `entryY=0.75` for the nullable ones, each with its own lane.
- An edge that must pass a column of tables goes through the gap between two tables, near the middle of the gap, never behind a table, along a table border or over an area title. Lines that share a gap sit 10 to 12 px apart.
- A reference of a table to itself is a small loop on the free side of the table, 28 px out. Keep 52 px between that side and the border of the area.
- The order of the FK rows is yours: put the FK whose target is higher on the page first. This removes crossings.
- Two tables in the same column connect on the same side, through the channel next to them.
- Order the lanes to get the fewest crossings.

## Correctness

- Every table has a primary key.
- Every FK column points to a PK or unique column that exists. No dangling references.
- Many-to-many goes through a join table with two FK columns (and a composite PK or its own id).
- Every column shows its type.
- One naming convention for the whole schema: singular or plural table names, snake_case or camelCase. When the real schema breaks it, draw the real names and report it.
- No invented relationships. A column that looks like a key but has no constraint gets no edge: leave the table unconnected and say so in the caption.

## Pages

- Up to about 12 tables: one page with every column.
- More: an overview page with all tables but only the PK and FK rows, then one page per domain with every column. A reference to a table of another domain uses a stub.
- A key that almost every table has (`owner_id`, `tenant_id`) hides the real structure: keep its row on the detail pages, leave out its lines, and say so in the caption. Draw those lines only on the page about users or accounts.
- Every page has a title and a short caption that explains `?`, dashed tables and anything left out.

## Areas

- On a page with more than one domain, put the tables of each domain in an area: a container rectangle with a light tint, a thin dashed border in the darker shade, and a bold title in the top left corner. One tint per domain, with its darker shade for border and title: green `#EAF5E4` and `#3F7D2A`, blue `#E8F1FB` and `#1D5FD1`, amber `#FFF4E0` and `#9A5B00`, violet `#F1ECFB` and `#6B3FA0`. The titles replace a legend.
- The tables are children of the area. Keep 28 px between the tables and the border, and 48 px at the top for the title. Leave at least 30 px between areas, 60 px when a lane runs between them.
- Areas never overlap and never contain a table of another domain. If a table sits far from its area, change the column order.
- A page with one domain needs no area. But from about 6 tables on, look for 2 to 4 groups first (people, catalog, progress): a page of equal white tables has no entry point.

## Layout

- Find the hearts: the tables with the most references (`pages`, `orders`, `users`). Put each one in the middle of its area, with the tables that reference it in the columns beside it.
- Place tables in columns with a shared left edge. A table and the table it references belong in neighboring columns: place the tables with one or two links first, then the hearts.
- Leave 100 to 140 px between columns (more with many lanes) and at least 56 px between tables in a column.
- Tables that stand side by side share their top edge. Line up the tops first, then route the edges.
- An edge has at most two bends. If it needs four, the table is in the wrong column: move it next to the table it references.
- Balance the column heights: move a table to a shorter column when that keeps its edges short.
- For more than about 8 tables, compute the coordinates and lanes yourself. `horizontalflow` leaves only about 25 px between tables, too tight for the markers.

## References

- [Redgate: 7 tips for a good ER diagram layout](https://www.red-gate.com/blog/vertabelo-tips-good-er-diagram-layout/): tinted areas, dashed shortcut tables, alignment
- [Redgate: improve your database diagram layout](https://www.red-gate.com/blog/improve-database-diagram-layout/): hearts, short lines
- [Dataedo: ERD best practices](https://docs.dataedo.com/data-catalog/database-diagrams/erd-best-practices): one diagram per module
- [draw.io: crow's foot notation](https://www.drawio.com/blog/crows-foot-notation): markers
