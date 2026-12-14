# AWS architecture rules

Use drawio's `aws4` shape library (style keys like `shape=mxgraph.aws4.<name>` and `mxgraph.aws4.resourceIcon` with `resIcon`). Pick the icon that matches the service; do not use a generic rectangle for a service that has an icon.

## Containment

- Every resource is inside the right boundary: Region > VPC > Availability Zone > subnet. Use nested groups (`parent`), not loose overlap.
- Regional and global services sit where they live: S3, DynamoDB, SQS, SNS, Lambda (outside the VPC unless attached) are outside the VPC but inside the Region; Route 53, CloudFront and IAM are outside the Region.
- Public subnet: ALB, NAT gateway, bastion, internet-facing endpoints. Private subnet: application servers, containers, databases, caches.
- An Internet gateway (IGW) is attached to the VPC border, not inside a subnet. A NAT gateway sits inside a public subnet, one per AZ for high availability.
- Multi-AZ designs repeat the same subnet layout in each AZ column. A column crossing subnet rows on purpose is not an overlap.
- Subnets are labeled with name and CIDR when known; the VPC is labeled with its CIDR.

## Flows

- Label data flows: protocol and port or the action ("HTTPS 443", "reads", "events").
- Traffic from the internet enters through the IGW (and a load balancer or CloudFront), never straight into a private subnet.
- Private subnet outbound traffic goes through a NAT gateway.
- Use one line style for sync calls and another (dashed) for async or replication, and add a legend.

## Layout

- Default to the AWS reference-architecture look: the request path reads **left to right**. Users, DNS and edge services (Route 53, CloudFront, WAF) sit in a column on the left, outside the Region; data stores and external systems sit on the right. Use `horizontalflow`, or place cells by hand in columns.
- Multi-AZ inside a VPC: AZs are horizontal bands (one row per AZ), and the subnet tiers (public, app, data) are columns that repeat in each band. A component that spans AZs (ALB, Auto Scaling group) sits on the band boundary or in a dashed box across both bands.
- Keep the diagram dense. Size each boundary to fit its children with about 20 to 30 px padding. Do not leave empty bands, empty corners or a large empty bottom in a Region or VPC. If a boundary looks mostly empty, shrink it or move nodes into it.
- When the layout is done, center the whole diagram on its drawio page area (see the checklist), so it opens in the middle of the page view.
- Put the services a component uses (Secrets Manager, ECR, CloudWatch) next to that component, not in a far column.
- Build boundaries first (Region, VPC, AZ, subnet), add resources to them, then lay out the resources of each subnet with `scope`.

## Reference style

- Edges: `edgeStyle=orthogonalEdgeStyle`, `rounded=1` (rounded corners), `strokeWidth=1.5`, `endSize=6`. For a data or request flow also set `flowAnimation=1`, which animates the line in the editor. Use `startArrow` for two-way traffic.
- Step badges: every step of every flow gets a small square badge (22 x 22, 28 wide for two characters, `rounded=1`, no stroke, white bold label) in the color of its flow, numbered in the order the flow runs. Number the main synchronous flow (0, 1, 2...) and letter the others (A, B, C..., or a prefix such as P1, R1, G1 for a third or fourth flow). The edge label keeps only the action or protocol ("poll", "HTTPS"), never the step id. Explain every badge in the caption, grouped by flow.
- Place a badge just above the middle of a horizontal edge, or just left of a vertical one, beside its label. It must not sit on a node, a label or a boundary border. To find the middle of an edge, export the diagram to SVG with `export_diagram` (each cell is a `<g data-cell-id=...>` with its path in page coordinates, offset by the export margin) and take the midpoint of the path.
- Sub-flows inside one boundary (for example "request" and "callback") go in a light grey lane (`fillColor=#EFF0F3`, `strokeColor=none`) with a small label in its top left corner.
- Give each part of the diagram its own light fill so the reader can separate the parts at a glance: one color for each lane, OU, account group or concern. Use soft tints with no stroke or a stroke in the matching darker shade, and keep the text dark. A palette that works: blue `#E8F1FB` (request, compute), pink `#FCE8F1` (events, messaging), green `#EAF5E4` (data, storage), amber `#FFF4E0` (delivery, CI/CD), violet `#F1ECFB` (network), red `#FDECEC` (security), grey `#EFF0F3` (observability, shared). Use the same color for the same concern in every diagram of a set, and name the colors in the legend.
- Keep edge labels short (a verb or a protocol). Put the longer story in the numbered caption, not on the line.

## Title, legend and flows

- Title block at the top left, outside the AWS Cloud box: bold, about 15 px. Line 1 names the system ("RAG Chatbot on Amazon Bedrock (Production)"). Line 2 lists its key qualities separated by ` | ` ("Multi-AZ | private subnets | KMS").
- Legend chips at the top right: one rounded chip for each flow, with the same fill and stroke as that flow's boundary. Each chip says which arrows belong to it ("Phase 2: Query (online), arrows 0-12").
- Color the arrows by flow. Each flow (for example the online request path and an async ingestion path) gets one stroke color, the same as the stroke of its boundary. Its step badges use the same color (see Step badges above).
- Use `strokeWidth=2` and `endArrow=block` when the diagram is large or busy, so the arrows stay readable when zoomed out.

## Grouping by concern

- Give a concern boundary a stroke in the darker shade of its fill and a bold title in the same shade (for example fill `#EAF3FB`, stroke and title `#147EBA`).
- Put each phase or workflow (query, ingestion) in its own box, and the components they share (an embeddings model, a vector store) in a "shared" box between them. If edges enter a box from the top, put its title at the bottom (`verticalAlign=bottom`).
- Put cross-cutting services (KMS, IAM, CloudWatch, CloudTrail, Budgets) in one row band, for example "Security and operations", with a title that says what they do ("KMS encrypts S3, AOSS, logs"). Do not draw an edge from each of them to every user.
- Edge services (Route 53, CloudFront + WAF) can be their own column inside the AWS Cloud box ("Global edge"), and the entry services of the Region (S3 web app, API Gateway, Cognito) a "Front door" column next to it.
