// Updates the style of every edge in a diagram through MCP: node evidence/H2-demo/edge-style.ts <file> key=value...
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const [file, ...pairs] = process.argv.slice(2);
const style = Object.fromEntries(pairs.map((p) => p.split("=")));
const c = new Client({ name: "edge-style", version: "0" });
await c.connect(new StdioClientTransport({ command: process.execPath, args: [join(import.meta.dirname, "../../packages/mcp/src/cli.ts")] }));
const txt = (r: any) => r.content.find((x: any) => x.type === "text")?.text;
const spec = JSON.parse(txt(await c.callTool({ name: "get_diagram", arguments: { file } })));
const ops = spec.pages[0].edges.map((e: any) => ({ op: "update", id: e.id, style }));
console.log("edges:", ops.length, "patch:", JSON.parse(txt(await c.callTool({ name: "patch_diagram", arguments: { file, ops } }))).ok);
const shot: any = await c.callTool({ name: "screenshot", arguments: { file } });
writeFileSync(join(import.meta.dirname, "aws-invoice-animated.png"), Buffer.from(shot.content.find((x: any) => x.type === "image").data, "base64"));
await c.close();
