// Demo: build an AWS-style diagram through MCP on the default daemon, post agent notes, print the editor URL.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const dir = process.argv[2];
mkdirSync(dir, { recursive: true });
const file = join(dir, "aws-demo.drawio");
writeFileSync(file, '<mxfile><diagram id="p1" name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>');
const c = new Client({ name: "demo", version: "0" });
await c.connect(new StdioClientTransport({ command: process.execPath, args: [join(import.meta.dirname, "../../packages/mcp/src/cli.ts")] }));
const txt = (r: any) => r.content.find((x: any) => x.type === "text")?.text;
const box = (id: string, label: string, x: number, y: number, w: number, h: number, stroke: string) =>
  ({ op: "addNode", id, label, geometry: { x, y, w, h }, style: { fillColor: "none", strokeColor: stroke, dashed: "1", verticalAlign: "top", align: "left", spacingLeft: "8", fontStyle: "1" } });
const ops = [
  box("region", "Region ap-southeast-1", 0, 0, 760, 420, "#147EBA"),
  box("vpc", "VPC 10.0.0.0/16", 20, 40, 720, 360, "#8C4FFF"),
  box("az1", "AZ a", 40, 80, 320, 300, "#879196"),
  box("az2", "AZ b", 400, 80, 320, 300, "#879196"),
  { op: "addNode", id: "alb", label: "ALB", geometry: { x: 330, y: 110, w: 100, h: 40 } },
  { op: "addNode", id: "app1", label: "App (ECS)", geometry: { x: 140, y: 200, w: 120, h: 50 } },
  { op: "addNode", id: "app2", label: "App (ECS)", geometry: { x: 500, y: 200, w: 120, h: 50 } },
  { op: "addNode", id: "db", label: "RDS primary", shape: "cylinder", geometry: { x: 150, y: 300, w: 100, h: 60 } },
  { op: "addNode", id: "db2", label: "RDS standby", shape: "cylinder", geometry: { x: 510, y: 300, w: 100, h: 60 } },
  { op: "addEdge", id: "e1", source: "alb", target: "app1", label: "HTTP" },
  { op: "addEdge", id: "e2", source: "alb", target: "app2", label: "HTTP" },
  { op: "addEdge", id: "e3", source: "app1", target: "db", label: "SQL" },
  { op: "addEdge", id: "e4", source: "app2", target: "db", label: "SQL" },
  { op: "addEdge", id: "e5", source: "db", target: "db2", label: "replication", style: { dashed: "1" } },
];
console.log("patch:", txt(await c.callTool({ name: "patch_diagram", arguments: { file, ops } })));
console.log(txt(await c.callTool({ name: "add_note", arguments: { file, text: "Built a 2-AZ layout: ALB in front, ECS app per AZ, RDS primary in AZ a with a standby in AZ b. Boundaries overlap on purpose.", ids: ["region", "vpc"] } })));
console.log(txt(await c.callTool({ name: "add_note", arguments: { file, text: "Decision needed: put the ALB in public subnets and the apps in private subnets?", ids: ["alb"], level: "warning" } })));
const shot: any = await c.callTool({ name: "screenshot", arguments: { file } });
writeFileSync(join(import.meta.dirname, "aws-demo.png"), Buffer.from(shot.content.find((x: any) => x.type === "image").data, "base64"));
console.log("open:", txt(await c.callTool({ name: "open_in_editor", arguments: { file } })));
await c.close();
