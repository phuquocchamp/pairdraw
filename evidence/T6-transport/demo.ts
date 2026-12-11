// Demo: two MCP clients, one daemon, dangling-edge issue. Prints a transcript.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const ROOT = "/private/tmp/claude-1574288596/s/612464129103/scratchpad/t6";
mkdirSync(ROOT, { recursive: true });
const home = mkdtempSync(join(ROOT, "d"));
const cli = join(import.meta.dirname, "../../packages/mcp/src/cli.ts");
const mk = async (s: string) => {
  const c = new Client({ name: s, version: "0" });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [cli], env: { ...(process.env as Record<string, string>), DIAGENT_HOME: home, DIAGENT_FAKE_ENGINE: "1", DIAGENT_PORT: "0", DIAGENT_SESSION: s } }));
  return c;
};
const pids = () => execFileSync("pgrep", ["-f", `daemon/src/main.ts --home=${home}`], { encoding: "utf8" }).trim().split("\n");
const say = (s: string) => console.log(s);
say("$ start two MCP clients at once (node packages/mcp/src/cli.ts, DIAGENT_HOME=<tmp>)");
const [a, b] = await Promise.all([mk("session-A"), mk("session-B")]);
say(`tools: ${(await a.listTools()).tools.map((t) => t.name).join(", ")}`);
await a.callTool({ name: "check_diagram", arguments: { file: "/demo.drawio" } });
say(`daemon processes for this home: ${pids().length} (pid ${pids().join(",")})`);
say(`lockfile pid: ${readFileSync(join(home, "run", "daemon.lock"), "utf8")}`);
const t = (r: any) => r.content[0].text;
say("\n[client A] patch_diagram /demo.drawio: addNode a, addNode b, addEdge e1 a->b");
say(t(await a.callTool({ name: "patch_diagram", arguments: { file: "/demo.drawio", ops: [{ op: "addNode", id: "a", label: "A" }, { op: "addNode", id: "b", label: "B" }, { op: "addEdge", id: "e1", source: "a", target: "b" }] } })));
say("\n[client B] get_diagram /demo.drawio (sees client A's write via the same daemon)");
const spec = JSON.parse(t(await b.callTool({ name: "get_diagram", arguments: { file: "/demo.drawio" } })));
say(`nodes=${spec.pages[0].nodes.map((n: any) => n.id)} edges=${spec.pages[0].edges.map((n: any) => n.id)}`);
say("\n[client B] patch_diagram: addEdge e2 a -> missing-node (dangling)");
const r: any = await b.callTool({ name: "patch_diagram", arguments: { file: "/demo.drawio", ops: [{ op: "addEdge", id: "e2", source: "a", target: "missing-node" }] } });
say(`isError=${r.isError ?? false}`);
say(t(r));
say(`\ndaemon processes after all calls: ${pids().length}`);
await a.close(); await b.close();
for (const p of pids()) process.kill(Number(p), "SIGTERM");
