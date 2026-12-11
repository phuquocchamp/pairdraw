// Reroutes the invoice diagram edges off the column borders with waypoints and makes them easier to see.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const file = process.argv[2];
const c = new Client({ name: "fix-edges", version: "0" });
await c.connect(new StdioClientTransport({ command: process.execPath, args: [join(import.meta.dirname, "../../packages/mcp/src/cli.ts")] }));
const txt = (r: any) => r.content.find((x: any) => x.type === "text")?.text;
const spec = JSON.parse(txt(await c.callTool({ name: "get_diagram", arguments: { file } })));
const edges = spec.pages[0].edges as { id: string; source: string; target: string }[];
const id = (s: string, t: string) => { const e = edges.find((x) => x.source === s && x.target === t); if (!e) throw new Error(`no edge ${s}->${t}`); return e.id; };
const port = (exitX: number, exitY: number, entryX: number, entryY: number) => ({ exitX: String(exitX), exitY: String(exitY), entryX: String(entryX), entryY: String(entryY) });

// Darker, thicker strokes and bigger arrowheads on every edge
const ops: any[] = edges.map((e) => ({ op: "update", id: e.id, style: { strokeColor: "#545B64", strokeWidth: "2", endSize: "6", fontColor: "#232F3E" } }));
const route = (s: string, t: string, style: Record<string, string> | null, points: { x: number; y: number }[] | null) =>
  ops.push({ op: "update", id: id(s, t), ...(style ? { style } : {}), points });

// Straight lines from the source boxes: no jog inside the 20 px gap between boundaries
route("srcloc", "sftp", port(1, 0.129, 0, 0.5), null);
route("srcloc", "lsftp", port(1, 0.986, 0, 0.5), null);
route("email", "sns", port(1, 0.5, 0, 0.375), null);
// Data lake to transformation: turn inside the transformation column, away from the borders
route("s3bills", "eb", port(1, 0.5, 0, 0.25), [{ x: 826, y: 278 }, { x: 826, y: 384 }]);
route("s3email", "eb", port(1, 0.5, 0, 0.75), [{ x: 826, y: 498 }, { x: 826, y: 412 }]);
route("s3tariff", "sfn", port(1, 0.5, 0, 0.5), [{ x: 826, y: 678 }, { x: 826, y: 698 }]);
// Into reporting: stay clear of the transformation/reporting borders and the lane top
route("lpush", "auroraRep", port(1, 0.5, 0, 0.5), [{ x: 1436, y: 548 }, { x: 1436, y: 228 }]);
route("snsErr", "auroraRep", port(1, 0.5, 0.5, 0), [{ x: 1238, y: 128 }, { x: 1238, y: 104 }, { x: 1528, y: 104 }]);

const r = JSON.parse(txt(await c.callTool({ name: "patch_diagram", arguments: { file, ops } })));
console.log("ops:", ops.length, "ok:", r.ok, r.error ?? "");
const shot: any = await c.callTool({ name: "screenshot", arguments: { file } });
writeFileSync(join(import.meta.dirname, "aws-invoice-edges.png"), Buffer.from(shot.content.find((x: any) => x.type === "image").data, "base64"));
await c.close();
