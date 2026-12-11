# BPMN rules

- Each process has one start event and at least one end event; every path reaches an end event.
- Every split gateway has a matching join of the same type: an exclusive split (XOR) closes with an XOR join, a parallel split (AND) with an AND join. Inclusive (OR) splits close with an OR join.
- Exclusive gateway outgoing flows are labeled with their condition; mark one as default where it applies.
- Tasks are labeled verb plus object ("Approve order").
- Each task belongs to one lane or pool (the role that does it). Lanes and pools are containers: tasks inside them are not overlaps.
- Message flows (dashed) connect different pools; sequence flows (solid) stay inside one pool and never cross a pool border.
- Layout: `horizontalflow`; lanes stacked vertically.
