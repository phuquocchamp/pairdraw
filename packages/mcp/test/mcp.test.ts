import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, describe, expect, it } from "vitest";

const ROOT = "/private/tmp/claude-1574288596/s/612464129103/scratchpad/t6";
mkdirSync(ROOT, { recursive: true });
const home = mkdtempSync(join(ROOT, "m"));
const cli = join(import.meta.dirname, "../src/cli.ts");
const clients: Client[] = [];

async function connectClient(session: string): Promise<Client> {
  const t = new StdioClientTransport({
    command: process.execPath,
    args: [cli],
    env: {
      ...(process.env as Record<string, string>),
      PAIRDRAW_HOME: home,
      PAIRDRAW_FAKE_ENGINE: "1",
      PAIRDRAW_PORT: "0",
      PAIRDRAW_IDLE_MINUTES: "5",
      PAIRDRAW_SESSION: session,
    },
  });
  const c = new Client({ name: `test-${session}`, version: "0" });
  await c.connect(t);
  clients.push(c);
  return c;
}
const json = (r: any) => JSON.parse(r.content[0].text);
const daemonPids = () =>
  execFileSync("pgrep", ["-f", `daemon/src/main.ts --home=${home}`], { encoding: "utf8" }).trim().split("\n").map(Number);

afterAll(async () => {
  await Promise.all(clients.map((c) => c.close()));
  try {
    for (const pid of daemonPids()) process.kill(pid, "SIGTERM");
  } catch {}
});

describe("pairdraw mcp", () => {
  it("two clients started at once share ONE daemon", async () => {
    const [a, b] = await Promise.all([connectClient("A"), connectClient("B")]);
    const names = (await a.listTools()).tools.map((t) => t.name).sort();
    expect(names).toEqual(["add_note", "clear_notes", "diff_versions", "edit_pages", "export_diagram", "get_diagram", "get_requests", "get_selection", "list_versions", "open_in_editor", "patch_diagram", "restore_version", "screenshot", "search_shapes"]);
    await a.callTool({ name: "patch_diagram", arguments: { file: "/x.drawio", ops: [{ op: "addNode", id: "n1", label: "hello" }] } });
    const raw: any = await b.callTool({ name: "get_diagram", arguments: { file: "/x.drawio" } });
    expect(raw.content[0].text).not.toContain("\n"); // compact JSON (evidence/I4-token-benchmark)
    const spec = json(raw);
    expect(spec.pages[0].nodes.map((n: any) => n.id)).toEqual(["n1"]); // B sees A's write
    const pids = daemonPids();
    expect(pids).toHaveLength(1);
    expect(Number.parseInt(readFileSync(join(home, "run", "daemon.lock"), "utf8"), 10)).toBe(pids[0]);
    expect(statSync(join(home, "run", "daemon.sock")).mode & 0o777).toBe(0o600);
    expect(statSync(join(home, "run", "token")).mode & 0o777).toBe(0o600);
  });

  it("add_note and clear_notes validate input and reach the daemon", async () => {
    const a = await connectClient("C");
    const ok = json(await a.callTool({ name: "add_note", arguments: { file: "/y.drawio", text: "Check the <b>edge</b>", ids: ["a"], level: "warning" } }));
    expect(ok).toMatchObject({ ok: true, count: 1 });
    for (const bad of [
      { file: "/y.drawio", text: "" },
      { file: "/y.drawio", text: "x".repeat(501) },
      { file: "/y.drawio", text: "x", level: "error" },
      { file: "relative.drawio", text: "x" },
    ]) {
      const res: any = await a.callTool({ name: "add_note", arguments: bad });
      expect(res.isError).toBe(true);
    }
    expect(json(await a.callTool({ name: "clear_notes", arguments: { file: "/y.drawio" } }))).toMatchObject({ ok: true, count: 0 });
  });

  it("rejects invalid input via zod", async () => {
    const a = await connectClient("D");
    const res: any = await a.callTool({ name: "patch_diagram", arguments: { file: "/y.drawio", ops: [{ op: "bogus" }] } });
    expect(res.isError).toBe(true);
  });

  it("screenshot returns image content", async () => {
    const a = await connectClient("E");
    const res: any = await a.callTool({ name: "screenshot", arguments: { file: "/x.drawio" } });
    expect(res.content[0]).toMatchObject({ type: "image", mimeType: "image/png" });
    expect(Buffer.from(res.content[0].data, "base64").subarray(1, 4).toString()).toBe("PNG");
  });

  it("recovers from a killed daemon (kill -9, stale lock) by respawning", async () => {
    const a = await connectClient("F");
    const [pid] = daemonPids();
    process.kill(pid, "SIGKILL");
    await new Promise((r) => setTimeout(r, 200));
    const fresh = await connectClient("G");
    const res = json(await fresh.callTool({ name: "get_diagram", arguments: { file: "/z.drawio" } }));
    expect(res.pages[0].nodes).toEqual([]);
    const [pid2] = daemonPids();
    expect(pid2).not.toBe(pid);
    // the old client reconnects transparently too
    expect(json(await a.callTool({ name: "get_diagram", arguments: { file: "/z.drawio" } })).pages[0].nodes).toEqual([]);
    expect(daemonPids()).toHaveLength(1);
    expect(existsSync(join(home, "run", "daemon.lock"))).toBe(true);
  });
});
