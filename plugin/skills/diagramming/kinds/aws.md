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

- `verticalflow` for a request path; keep the internet at the top and data stores at the bottom.
- Build boundaries first (Region, VPC, AZ, subnet), add resources to them, then lay out the resources of each subnet with `scope`.
