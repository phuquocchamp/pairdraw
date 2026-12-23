# Architecture diagram rules

For every system, software or cloud architecture diagram. A cloud file (today [aws.md](aws.md)) adds its own rules on top of these; read both.

## Shapes

- For every service or product that has an icon (cloud services, Kubernetes, databases, queues, SaaS), call `search_shapes` and use its style and size. Do not use a generic rectangle when an icon exists.
- Form of a card: `rounded`, 170 x 60, `arcSize=8`, `absoluteArcSize=1`, white, stroke in the color of its zone. Icon 32 x 32 at x 11, y 14; name bold 14 px and technology 11 px grey as child texts from x 52. Every card has an icon or none has one. AWS `resourceIcon` glyphs need `fillColor=#ffffff` and the zone color as `strokeColor`; an icon with `image=` cannot be recolored, so choose another one.
- Vendor-neutral products (Kafka, Redis, PostgreSQL) often exist only in the set of one cloud vendor, in its colors. Use the glyph as a small icon (about 32 px) inside your own card, filled with the stroke color of its zone, so that all icons look like one set. All cards of a page have one form: icon left, bold name, grey technology line.
- Plain rectangles are fine for your own components (an "Order service"), with the technology in the label when it helps ("Order service (Go)").

## Containment

- Every component sits inside the boundary where it runs or who owns it: trust zone (internet, edge, private network), account, cluster, network, subnet. Use nested groups (`parent`), not loose overlap.
- Users, third-party APIs and partner systems sit outside the boundary of the system in scope.
- Label a network boundary with its name and address range when known.

## Flows

- Label data flows: protocol and port or the action ("HTTPS 443", "reads", "events").
- Traffic from the internet enters through an entry point (load balancer, API gateway, CDN), never straight into a private zone.
- Use one line style for sync calls and another (dashed) for async or replication, and add a legend.

## Layout

- The request path reads **left to right**. Users, DNS and edge services sit in a column on the left; data stores and external systems sit on the right. An external system that would hide behind a store goes straight below (or above) the service that calls it. Use `horizontalflow`, or place cells by hand in columns.
- Keep the diagram dense. Size each boundary to fit its children with about 20 to 30 px padding. Do not leave empty bands, empty corners or a large empty bottom in a boundary. If a boundary looks mostly empty, shrink it or move nodes into it. Zones that stand side by side have the same top and the same height.
- When the layout is done, center the whole diagram on its drawio page area (see the checklist), so it opens in the middle of the page view.
- Put the services a component uses (secrets, registry, logs) next to that component, not in a far column.
- Build boundaries first, add components to them, then lay out the components of each boundary with `scope`.

## Reference style

- Edges: `edgeStyle=orthogonalEdgeStyle`, `rounded=1` (rounded corners), `strokeWidth=1.5`, `endSize=6`. `flowAnimation=1` animates a flow in the editor, but it draws the line dashed, in pictures too: when dashed means async in your legend, set it on the async flow only. Use `startArrow` for two-way traffic.
- One focal flow: the flow the diagram is about (usually the request path) gets the strongest color and step badges. A second flow gets its own color and badges only when the reader needs its order, for example an async pipeline the diagram is also about. Supporting relations (logs, metrics, scraping, auth checks) get no badges: thin grey arrows, named once in a legend chip.
- Step badges: every step of a badged flow gets a small square badge (22 x 22, 28 wide for two characters, `rounded=1`, no stroke, white bold label) in the color of its flow, numbered in the order the flow runs. Number the main synchronous flow (0, 1, 2...) and letter the others (A, B, C..., or a prefix such as P1, R1, G1 for a third or fourth flow). The edge label keeps only the action or protocol ("poll", "HTTPS"), never the step id. Explain every badge in the caption, grouped by flow.
- On a horizontal edge the badge sits above the line and the label below it (`verticalAlign=top`, `labelBackgroundColor=none`): the two never collide. On a vertical edge: badge left, label right.
- Two flows are never equally strong: the focal flow has `strokeWidth=2`, the second one 1.5 and a calmer color.
- Place a badge just above the middle of a horizontal edge, or just left of a vertical one, beside its label. It must not sit on a node, a label or a boundary border. To find the middle of an edge, export the diagram to SVG with `export_diagram` (each cell is a `<g data-cell-id=...>` with its path in page coordinates, offset by the export margin) and take the midpoint of the path.
- Sub-flows inside one boundary (for example "request" and "callback") go in a light grey lane (`fillColor=#EFF0F3`, `strokeColor=none`) with a small label in its top left corner.
- Give each part of the diagram its own light fill so the reader can separate the parts at a glance: one color for each lane, account group or concern. Use soft tints with no stroke or a stroke in the matching darker shade, and keep the text dark. A palette that works: blue `#E8F1FB` (request, compute), pink `#FCE8F1` (events, messaging), green `#EAF5E4` (data, storage), amber `#FFF4E0` (delivery, CI/CD), violet `#F1ECFB` (network), red `#FDECEC` (security), grey `#EFF0F3` (observability, shared). Use the same color for the same concern in every diagram of a set, and name the colors in the legend.
- Keep edge labels short (a verb or a protocol). Put the longer story in the numbered caption, not on the line.

## Title, legend and flows

- Title block at the top left, outside the outermost boundary: bold, about 15 px. Line 1 names the system ("RAG Chatbot on Amazon Bedrock (Production)"). Line 2 lists its key qualities separated by ` | ` ("Multi-AZ | private subnets | KMS").
- Legend chips at the top right: one rounded chip for each flow, with the same fill and stroke as that flow's boundary. Each chip says which arrows belong to it ("Phase 2: Query (online), arrows 0-12").
- Color the arrows by flow. Each flow (for example the online request path and an async ingestion path) gets one stroke color, the same as the stroke of its boundary. Its step badges use the same color (see Step badges above).
- Use `strokeWidth=2` and `endArrow=block` when the diagram is large or busy, so the arrows stay readable when zoomed out.

## Grouping by concern

- Give a concern boundary a stroke in the darker shade of its fill and a bold title in the same shade (for example fill `#EAF3FB`, stroke and title `#147EBA`).
- Put each phase or workflow (query, ingestion) in its own box, and the components they share (an embeddings model, a vector store) in a "shared" box between them. If edges enter a box from the top, put its title at the bottom (`verticalAlign=bottom`).
- Put cross-cutting services (encryption, identity, monitoring, audit, budgets) in one row band, for example "Security and operations", with a title that says what they do. Do not draw an edge from each of them to every user. The same holds for monitoring and logging: "Prometheus scrapes all services" is one edge to the boundary of those services, or a line in the band title, not one edge per service.
- Edge services can be their own column inside the outermost boundary ("Global edge"), and the entry services of the system a "Front door" column next to it.

## References

- [Microsoft: microservices on AKS](https://learn.microsoft.com/en-us/azure/architecture/reference-architectures/containers/aks-microservices/aks-microservices): request path from left to right, supporting services in a row below
- [AWS networking guide: diagram conventions](https://aws.github.io/aws-networking-best-practices/community/conventions/): simple enough for a napkin, never color alone
