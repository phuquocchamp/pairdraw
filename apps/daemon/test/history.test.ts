import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Browser } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMcpServer, DaemonClient } from "../../../packages/mcp/src/index.ts";
import { cellsOf, launch, openTab, startLive, tmpDir, until } from "./live-helpers.ts";

const EVIDENCE = fileURLToPath(new URL("../../../evidence/I5-history/", import.meta.url));
const dir = realpathSync(tmpDir("hist"));
let browser: Browser;
let live: Awaited<ReturnType<typeof startLive>>;
let mcp: Client;
beforeAll(async () => {
  browser = await launch();
  live = await startLive(4835);
  const server = createMcpServer(new DaemonClient({ home: live.home }), "hist-session");
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  mcp = new Client({ name: "hist-test", version: "0" });
  await mcp.connect(a);
});
afterAll(async () => {
  await browser?.close();
  await live?.stop();
});

const XML = (cells: string) =>
  `<mxfile><diagram id="p1" name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel></diagram></mxfile>`;
const node = (id: string, label: string, x: number, y: number) =>
  `<mxCell id="${id}" value="${label}" style="rounded=1;whiteSpace=wrap;html=1;" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="120" height="60" as="geometry"/></mxCell>`;
const tool = async (name: string, args: Record<string, unknown>) => {
  const r: any = await mcp.callTool({ name, arguments: args });
  if (r.isError) throw new Error(r.content[0].text);
  return JSON.parse(r.content[0].text);
};
const out: string[] = [];

describe("version history", () => {
  it("keeps a version per change with its author, diffs two versions by meaning and restores one", async () => {
    const file = join(dir, "h.drawio");
    writeFileSync(file, XML(node("a", "Alpha", 40, 40) + node("b", "Beta", 240, 40)));

    const p = await tool("patch_diagram", { file, ops: [{ op: "addNode", id: "c", label: "Cache", shape: "cylinder" }, { op: "addEdge", id: "e1", source: "a", target: "c", label: "reads" }] });
    expect(p.version).toBe(2);

    const t = await openTab(browser, live.daemon, file);
    await t.page.evaluate(() => {
      const g = (window as any).pairdrawSync.ui.editor.graph;
      g.model.setValue(g.model.getCell("a"), "Alpha API");
      g.moveCells([g.model.getCell("b")], 0, 100);
    });
    await until(() => tool("list_versions", { file }), (r) => r.total === 3, 8000);

    const before = readFileSync(file, "utf8");
    writeFileSync(file, before.replace('value="Beta"', 'value="Beta (git)"'));
    await until(() => tool("list_versions", { file }), (r) => r.total === 4, 8000);

    const list = await tool("list_versions", { file });
    expect(list.versions.map((v: any) => [v.v, v.author])).toEqual([[4, "external"], [3, "tab"], [2, "agent"], [1, "disk"]]);
    expect(list.versions[2]).toMatchObject({ client: "hist-test", summary: "addNode 1, addEdge 1" });
    out.push("list_versions: " + JSON.stringify(list));

    const d13 = await tool("diff_versions", { file, from: 1, to: 3 });
    out.push("diff 1..3: " + JSON.stringify(d13));
    const pg = d13.pages[0];
    expect(pg.added.map((x: any) => x.id).sort()).toEqual(["c", "e1"]);
    expect(pg.added.find((x: any) => x.id === "e1")).toMatchObject({ kind: "edge", source: "a", target: "c", label: "reads" });
    expect(pg.changed).toEqual([{ id: "a", kind: "node", label: "Alpha API", fields: ["label"], before: "Alpha" }]);
    expect(pg.moved).toEqual([{ id: "b", label: "Beta" }]);
    expect(d13.summary).toBe('added "Cache", "reads"; renamed "Alpha" to "Alpha API"; moved 1');

    const d34 = await tool("diff_versions", { file, from: 3 });
    expect(d34.to).toBe(4);
    expect(d34.summary).toBe('renamed "Beta" to "Beta (git)"');

    const r = await tool("restore_version", { file, version: 1 });
    expect(r).toMatchObject({ ok: true, restored: 1, version: 5 });
    const cells = await until(() => cellsOf(t.page), (c) => c.map((x) => x.id).join() === "a,b", 8000);
    expect(cells.map((x) => `${x.id}:${x.value}`)).toEqual(["a:Alpha", "b:Beta"]);
    expect(readFileSync(file, "utf8")).not.toContain("Cache");
    const d15 = await tool("diff_versions", { file, from: 1, to: 5 });
    expect(d15.summary).toBe("no change");
    const last = (await tool("list_versions", { file })).versions[0];
    expect(last).toMatchObject({ v: 5, author: "restore", summary: "restored version 1" });

    await expect(tool("restore_version", { file, version: 99 })).rejects.toThrow(/no version 99/);
    writeFileSync(join(EVIDENCE, "history.txt"), out.join("\n\n") + "\n");
    await t.context.close();
  });
});
