// Gives each phase column of the invoice diagram its own tint through MCP: node evidence/H2-demo/phase-colors.ts <file>
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const file = process.argv[2];
// fill, stroke, title color per phase
const phases: Record<string, [string, string, string]> = {
  ingest: ["#EAF3FB", "#3F8FD2", "#1F5F99"],
  lake: ["#EFF6E8", "#7AA116", "#4D6B0D"],
  transform: ["#FDF3EA", "#ED7100", "#A84F00"],
  report: ["#F4EEFD", "#8C4FFF", "#5B2DB8"],
};
const lanes: Record<string, string> = { lane1: "transform", lane2: "transform" };
const c = new Client({ name: "phase-colors", version: "0" });
await c.connect(new StdioClientTransport({ command: process.execPath, args: [join(import.meta.dirname, "../../packages/mcp/src/cli.ts")] }));
const txt = (r: any) => r.content.find((x: any) => x.type === "text")?.text;
const spec = JSON.parse(txt(await c.callTool({ name: "get_diagram", arguments: { file } })));
const nodes = spec.pages[0].nodes as { id: string; parent?: string }[];
const ops: any[] = [];
for (const [id, [fill, stroke, font]] of Object.entries(phases)) ops.push({ op: "update", id, style: { fillColor: fill, strokeColor: stroke, fontColor: font, rounded: "1", arcSize: "2", absoluteArcSize: "1" } });
for (const [id, ph] of Object.entries(lanes)) ops.push({ op: "update", id, style: { fillColor: "#FFFFFF", strokeColor: phases[ph][1], dashed: "1", fontColor: phases[ph][2], rounded: "1", absoluteArcSize: "1", arcSize: "12" } });
// icon labels sat on a white box; on a tinted column the label background must go
const containers = new Set(["src", "cloud", ...Object.keys(phases), ...Object.keys(lanes)]);
for (const n of nodes) if (!containers.has(n.id) && !n.id.startsWith("badge") && !["srcloc", "tariff"].includes(n.id)) ops.push({ op: "update", id: n.id, style: { labelBackgroundColor: null } });
const r = JSON.parse(txt(await c.callTool({ name: "patch_diagram", arguments: { file, ops } })));
console.log("ops:", ops.length, "ok:", r.ok, r.error ?? "");
const shot: any = await c.callTool({ name: "screenshot", arguments: { file } });
writeFileSync(join(import.meta.dirname, "aws-invoice-phases.png"), Buffer.from(shot.content.find((x: any) => x.type === "image").data, "base64"));
await c.close();
