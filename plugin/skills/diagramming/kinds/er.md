# ER diagram rules

- Each table or entity lists its columns, with the primary key marked.
- Every foreign key points to an existing table and a column that is its key. No dangling references.
- Cardinality is marked at both ends of every relationship (1, 0..1, 1..N, 0..N, or crow's foot).
- Relationship edges carry a verb label when the meaning is not obvious from the table names.
- Many-to-many relationships use a join table with two foreign keys.
- No orphan tables unless the user said so.
- Names follow one convention (singular or plural, snake_case or camelCase) across the diagram.
- Layout: `verticalflow`, or `organic` for dense schemas. Keep related tables adjacent.
