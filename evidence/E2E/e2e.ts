// End-to-end smoke: MCP stdio client -> daemon (auto-started) -> real headless drawio engine -> file on disk.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const ROOT = "/private/tmp/claude-1574288596/s/612464129103/scratchpad/e2e";
mkdirSync(ROOT, { recursive: true });
const home = mkdtempSync(join(ROOT, "h"));
const file = join(home, "arch.drawio");
writeFileSync(file, '<mxfile><diagram id="p1" name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>');
const cli = join(import.meta.dirname, "../../packages/mcp/src/cli.ts");
const c = new Client({ name: "e2e", version: "0" });
const t0 = Date.now();
await c.connect(new StdioClientTransport({ command: process.execPath, args: [cli], env: { ...(process.env as Record<string, string>), DIAGENT_HOME: home, DIAGENT_PORT: "0", DIAGENT_SESSION: "e2e" } }));
const txt = (r: any) => r.content.find((x: any) => x.type === "text")?.text;
const ops = [
  { op: "addNode", id: "user", label: "User", shape: "actor" },
  { op: "addNode", id: "web", label: "Web app" },
  { op: "addNode", id: "api", label: "API" },
  { op: "addNode", id: "db", label: "Postgres", shape: "cylinder" },
  { op: "addNode", id: "cache", label: "Redis", shape: "cylinder" },
  { op: "addEdge", id: "e1", source: "user", target: "web", label: "HTTPS" },
  { op: "addEdge", id: "e2", source: "web", target: "api", label: "REST" },
  { op: "addEdge", id: "e3", source: "api", target: "db", label: "SQL" },
  { op: "addEdge", id: "e4", source: "api", target: "cache" },
  { op: "layout", algorithm: "verticalflow" },
];
let t = Date.now();
console.log("patch_diagram:", txt(await c.callTool({ name: "patch_diagram", arguments: { file, ops } })), `(${Date.now() - t} ms, includes daemon + Chrome cold start ${t - t0} ms connect)`);
t = Date.now();
console.log("patch_diagram (warm, relabel):", txt(await c.callTool({ name: "patch_diagram", arguments: { file, ops: [{ op: "update", id: "cache", label: "Redis cache" }] } })), `(${Date.now() - t} ms)`);
const spec = JSON.parse(txt(await c.callTool({ name: "get_diagram", arguments: { file } })));
console.log("get_diagram nodes:", spec.pages[0].nodes.map((n: any) => `${n.id}:${n.label}`).join(", "));
console.log("get_diagram edges:", spec.pages[0].edges.map((e: any) => `${e.source}->${e.target}`).join(", "));
const shot: any = await c.callTool({ name: "screenshot", arguments: { file } });
const img = shot.content.find((x: any) => x.type === "image");
writeFileSync(join(import.meta.dirname, "01-mcp-real-engine.png"), Buffer.from(img.data, "base64"));
console.log("screenshot:", img.mimeType, Buffer.from(img.data, "base64").length, "bytes");
console.log("file on disk has cache label:", readFileSync(file, "utf8").includes("Redis cache"));
console.log("\n$ node packages/lint/src/cli.ts arch.drawio");
try { console.log(execFileSync(process.execPath, [join(import.meta.dirname, "../../packages/lint/src/cli.ts"), file], { encoding: "utf8" }).trim(), "\nexit=0"); } catch (e: any) { console.log(e.stdout, `exit=${e.status}`); }
await c.close();
try { for (const p of execFileSync("pgrep", ["-f", `home=${home}`], { encoding: "utf8" }).trim().split("\n")) process.kill(Number(p), "SIGTERM"); } catch {}
