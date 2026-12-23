# AWS architecture rules

Read [architecture.md](architecture.md) first: it has the flow, layout, style, title, legend and grouping rules. This file adds what is specific to AWS.

Use drawio's `aws4` shape library (style keys like `shape=mxgraph.aws4.<name>` and `mxgraph.aws4.resourceIcon` with `resIcon`). Pick the icon that matches the service; do not use a generic rectangle for a service that has an icon.

## Containment

- Every resource is inside the right boundary: Region > VPC > Availability Zone > subnet. Use nested groups (`parent`), not loose overlap.
- Regional and global services sit where they live: S3, DynamoDB, SQS, SNS, Lambda (outside the VPC unless attached) are outside the VPC but inside the Region; Route 53, CloudFront and IAM are outside the Region.
- Public subnet: internet-facing ALB, NAT gateway, bastion, internet-facing endpoints. Private subnet: internal ALB, application servers, containers, databases, caches, VPC-attached Lambda (one icon in a dashed box over both subnets).
- An Internet gateway (IGW), a VPN gateway and a gateway endpoint are attached to the VPC border, not inside a subnet. An interface endpoint is inside a private subnet. An office network is a group left of the Region. A NAT gateway sits inside a public subnet, one per AZ for high availability.
- Multi-AZ designs repeat the same subnet layout in each AZ column. A column crossing subnet rows on purpose is not an overlap.
- Subnets are labeled with name and CIDR when known; the VPC is labeled with its CIDR.

## Flows

- Traffic from the internet enters through the IGW (and a load balancer or CloudFront), never straight into a private subnet.
- Private subnet outbound traffic goes through a NAT gateway, or through a VPC endpoint to S3 and other AWS services. In a VPC without internet access, every AWS service that is called needs an endpoint: draw it or say it in the caption.

## Layout

- Default to the AWS reference-architecture look (the left-to-right layout of architecture.md): Route 53, CloudFront and WAF sit in the left column, outside the Region.
- Multi-AZ inside a VPC: AZs are horizontal bands (one row per AZ), and the subnet tiers (public, app, data) are columns that repeat in each band. A component that spans AZs (ALB, Auto Scaling group) is one icon inside a dashed box that covers the subnets of its tier in both bands, named after the service. It never floats between the bands: a reader would think it is outside every subnet. The dashed box must not cover a title: start it 26 px below the top of the first subnet, and put the titles of the second zone and its subnets at the bottom (`verticalAlign=bottom`). An Auto Scaling group is such a box with one EC2 icon per zone.
- The services a component uses (Secrets Manager, ECR, CloudWatch) sit next to that component.
- Icons are 52 x 52 with `aspect=fixed` (the library size of 78 is too large for a page with subnets). Set `whiteSpace` to null for their labels so that they stay on one line. Give subnets a light fill, and boundary titles a dark text (`#232F3E`), not the pale library grey.
- A replication or failover line runs inside its tier: in the free strip beside the icons, not outside the subnets.
- This grid is fixed: set the coordinates yourself, no `layout` op.
- Build the boundaries Region, VPC, AZ and subnet first, add resources to them, then add the resources. Zones are 40 px apart, so that a label fits between them. Regional services (S3, SQS, EventBridge) stand in one row below the VPC, each under the component that uses it, and the Region ends right after the last one.

## Grouping

- The title block sits outside the AWS Cloud box.
- The cross-cutting band holds KMS, IAM, CloudWatch, CloudTrail and Budgets, with a title that says what they do ("KMS encrypts S3, AOSS, logs").
- Edge services (Route 53, CloudFront + WAF) can be their own "Global edge" column inside the AWS Cloud box, and the entry services of the Region (S3 web app, API Gateway, Cognito) a "Front door" column next to it.

## References

- [AWS networking guide: diagram conventions](https://aws.github.io/aws-networking-best-practices/community/conventions/): icon use, contrast, short labels below the icon
