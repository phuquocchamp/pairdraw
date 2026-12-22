# AWS architecture rules

Read [architecture.md](architecture.md) first: it has the flow, layout, style, title, legend and grouping rules. This file adds what is specific to AWS.

Use drawio's `aws4` shape library (style keys like `shape=mxgraph.aws4.<name>` and `mxgraph.aws4.resourceIcon` with `resIcon`). Pick the icon that matches the service; do not use a generic rectangle for a service that has an icon.

## Containment

- Every resource is inside the right boundary: Region > VPC > Availability Zone > subnet. Use nested groups (`parent`), not loose overlap.
- Regional and global services sit where they live: S3, DynamoDB, SQS, SNS, Lambda (outside the VPC unless attached) are outside the VPC but inside the Region; Route 53, CloudFront and IAM are outside the Region.
- Public subnet: ALB, NAT gateway, bastion, internet-facing endpoints. Private subnet: application servers, containers, databases, caches.
- An Internet gateway (IGW) is attached to the VPC border, not inside a subnet. A NAT gateway sits inside a public subnet, one per AZ for high availability.
- Multi-AZ designs repeat the same subnet layout in each AZ column. A column crossing subnet rows on purpose is not an overlap.
- Subnets are labeled with name and CIDR when known; the VPC is labeled with its CIDR.

## Flows

- Traffic from the internet enters through the IGW (and a load balancer or CloudFront), never straight into a private subnet.
- Private subnet outbound traffic goes through a NAT gateway.

## Layout

- Default to the AWS reference-architecture look (the left-to-right layout of architecture.md): Route 53, CloudFront and WAF sit in the left column, outside the Region.
- Multi-AZ inside a VPC: AZs are horizontal bands (one row per AZ), and the subnet tiers (public, app, data) are columns that repeat in each band. A component that spans AZs (ALB, Auto Scaling group) sits on the band boundary or in a dashed box across both bands.
- The services a component uses (Secrets Manager, ECR, CloudWatch) sit next to that component.
- Build the boundaries Region, VPC, AZ and subnet first, add resources to them, then lay out the resources of each subnet with `scope`.

## Grouping

- The title block sits outside the AWS Cloud box.
- The cross-cutting band holds KMS, IAM, CloudWatch, CloudTrail and Budgets, with a title that says what they do ("KMS encrypts S3, AOSS, logs").
- Edge services (Route 53, CloudFront + WAF) can be their own "Global edge" column inside the AWS Cloud box, and the entry services of the Region (S3 web app, API Gateway, Cognito) a "Front door" column next to it.
