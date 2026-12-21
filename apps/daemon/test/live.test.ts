import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Browser } from "playwright-core";
import WebSocket from "ws";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMcpServer, DaemonClient } from "../../../packages/mcp/src/index.ts";
import { EVIDENCE, cellsOf, center, launch, openTab, startLive, tabHash, tmpDir, until } from "./live-helpers.ts";

const PORT = 4820;
let live: Awaited<ReturnType<typeof startLive>>;
let browser: Browser;
let mcp: Client;
const dir = tmpDir("live");
const base = () => `http://127.0.0.1:${PORT}`;

const BASE_XML = (cells: string) =>
  `<mxfile><diagram id="p1" name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel></diagram></mxfile>`;
const node = (id: string, label: string, x: number, y: number) =>
  `<mxCell id="${id}" value="${label}" style="rounded=1;whiteSpace=wrap;html=1;" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="120" height="60" as="geometry"/></mxCell>`;

const patch = (file: string, ops: unknown[]) => mcp.callTool({ name: "patch_diagram", arguments: { file, ops } });
const engineSpec = (file: string) => live.engine.getSpec(file);

beforeAll(async () => {
  live = await startLive(PORT);
  browser = await launch();
  const server = createMcpServer(new DaemonClient({ home: live.home }), "test-session");
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  mcp = new Client({ name: "t", version: "0" });
  await mcp.connect(a);
});
afterAll(async () => {
  await mcp?.close();
  await browser?.close();
  await live?.stop();
});

describe("live sync", () => {
  it("MCP patch appears in an open tab within 1 s, as one undo step", async () => {
    const file = join(dir, "agent.drawio");
    writeFileSync(file, BASE_XML(node("mine", "mine", 40, 40)));
    const { page, context } = await openTab(browser, live.daemon, file);
    expect((await cellsOf(page)).map((c) => c.id)).toEqual(["mine"]);
    const before = await page.evaluate(() => (window as any).pairdrawSync.undoSize());
    const t0 = Date.now();
    const res: any = await patch(file, [
      { op: "addNode", id: "a", label: "Alpha" },
      { op: "addNode", id: "b", label: "Beta" },
      { op: "addEdge", id: "e", source: "a", target: "b" },
    ]);
    expect(res.isError).toBeFalsy();
    const seen = await until(() => cellsOf(page), (c) => c.length === 4, 1000);
    const ms = Date.now() - t0;
    expect(seen.map((c) => c.id)).toEqual(["a", "b", "e", "mine"]);
    expect(ms).toBeLessThan(1000);
    const after = await page.evaluate(() => (window as any).pairdrawSync.undoSize());
    expect(after.size).toBe(before.size + 1);
    await page.mouse.click(700, 500);
    await page.keyboard.press("ControlOrMeta+z");
    expect((await cellsOf(page)).map((c) => c.id)).toEqual(["mine"]);
    // the undo is a local change and goes back to the engine and the file
    await until(() => engineSpec(file), (s) => s.pages[0].nodes.length === 1);
    expect((await engineSpec(file)).pages[0].nodes.map((n) => n.id)).toEqual(["mine"]);
    await context.close();
  });

  it("tab edit (move + relabel with real mouse and keyboard) reaches the engine and the file", async () => {
    const file = join(dir, "edit.drawio");
    writeFileSync(file, BASE_XML(node("n1", "Start", 200, 200)));
    const { page, context } = await openTab(browser, live.daemon, file);
    const undo0 = await page.evaluate(() => (window as any).pairdrawSync.undoSize().size);
    const c = await center(page, "n1");
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    await page.mouse.move(c.x + 100, c.y + 80, { steps: 8 });
    await page.mouse.up();
    // wait on real state, not time: the move has reached the engine
    await until(() => engineSpec(file), (s) => (s.pages[0].nodes[0]?.geometry?.x ?? 200) > 250, 10_000);
    await page.keyboard.press("F2");
    // the in-place editor exists and has focus before anything is typed
    await until(() => page.evaluate(() => (window as any).pairdrawSync.ui.editor.graph.isEditing() && document.activeElement?.classList.contains("mxCellEditor")), (v) => v === true, 5000);
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("Browser");
    await until(() => page.evaluate(() => document.querySelector(".mxCellEditor")?.textContent), (t) => t === "Browser", 5000);
    await page.mouse.click(1000, 700);
    const spec = await until(() => engineSpec(file), (s) => s.pages[0].nodes[0]?.label === "Browser" && s.pages[0].nodes[0].geometry!.x !== 200, 10_000);
    const n = spec.pages[0].nodes[0];
    expect(n.label).toBe("Browser");
    expect(n.geometry!.x).toBeGreaterThan(250);
    const onDisk = await until(() => readFileSync(file, "utf8"), (x) => x.includes("Browser"));
    expect(onDisk).toContain('value="Browser"');
    const engineHash = () => live.engine.sync!.snapshot(file).then((s) => s.hash);
    await until(async () => (await tabHash(page)) === (await engineHash()), (v) => v, 5000);
    expect(await tabHash(page)).toBe(await engineHash());
    // the engine's answer to my own edits must not add undo steps: one drag + one relabel = 2
    expect((await page.evaluate(() => (window as any).pairdrawSync.undoSize().size)) - undo0).toBe(2);
    expect(await page.evaluate(() => (window as any).pairdrawSync.stats)).toMatchObject({ resyncs: 0, errors: [] });
    await context.close();
  });

  it("two tabs converge, also on a concurrent same-property edit (engine wins), hashes equal", async () => {
    const file = join(dir, "two.drawio");
    writeFileSync(file, BASE_XML(node("a", "A", 40, 40) + node("b", "B", 300, 40)));
    const t1 = await openTab(browser, live.daemon, file);
    const t2 = await openTab(browser, live.daemon, file);
    const setLabel = (p: typeof t1.page, id: string, v: string) =>
      p.evaluate(([i, val]) => { const g = (window as any).pairdrawSync.ui.editor.graph; g.model.setValue(g.model.getCell(i), val); }, [id, v]);
    const move = (p: typeof t1.page, id: string, x: number) =>
      p.evaluate(([i, nx]) => { const g = (window as any).pairdrawSync.ui.editor.graph; const c = g.model.getCell(i); const geo = c.geometry.clone(); geo.x = nx; g.model.setGeometry(c, geo); }, [id, x] as [string, number]);
    // different cells
    await Promise.all([setLabel(t1.page, "a", "from-1"), move(t2.page, "b", 500)]);
    // same property of the same cell, at the same time
    await Promise.all([setLabel(t1.page, "a", "X1"), setLabel(t2.page, "a", "X2")]);
    const engineHash = async () => (await live.engine.sync!.snapshot(file)).hash;
    await until(async () => [await tabHash(t1.page), await tabHash(t2.page), await engineHash()], (h) => h[0] === h[1] && h[1] === h[2], 5000);
    const [c1, c2, spec] = [await cellsOf(t1.page), await cellsOf(t2.page), await engineSpec(file)];
    expect(c1).toEqual(c2);
    expect(c1.find((c) => c.id === "b")!.x).toBe(500);
    const label = spec.pages[0].nodes.find((n) => n.id === "a")!.label;
    expect(["X1", "X2"]).toContain(label);
    expect(c1.find((c) => c.id === "a")!.value).toBe(label);
    const hs = [await tabHash(t1.page), await tabHash(t2.page), await engineHash()];
    expect(new Set(hs).size).toBe(1);
    await t1.page.screenshot({ path: join(EVIDENCE, "two-tabs-converged.png") });
    await t1.context.close();
    await t2.context.close();
  });

  it("page view and grid toggled in a tab are saved in the file and kept on reopen", async () => {
    const file = join(dir, "view.drawio");
    writeFileSync(file, BASE_XML(node("a", "A", 40, 40)));
    const t1 = await openTab(browser, live.daemon, file);
    const view = (p: typeof t1.page) => p.evaluate(() => { const g = (window as any).pairdrawSync.ui.editor.graph; return { page: g.pageVisible, grid: g.isGridEnabled() }; });
    expect(await view(t1.page)).toEqual({ page: true, grid: true });
    await t1.page.evaluate(() => { const a = (window as any).pairdrawSync.ui.actions; a.get("pageView").funct(); a.get("grid").funct(); });
    const onDisk = await until(() => readFileSync(file, "utf8"), (x) => x.includes('page="0"') && x.includes('grid="0"'), 5000);
    expect(onDisk).toContain('page="0"');
    expect(onDisk).toContain('grid="0"');
    await t1.context.close();
    const t2 = await openTab(browser, live.daemon, file);
    expect(await view(t2.page)).toEqual({ page: false, grid: false });
    expect(await t2.page.evaluate(() => (window as any).pairdrawSync.stats)).toMatchObject({ resyncs: 0, errors: [] });
    await t2.context.close();
  });

  it("external file rewrite reloads all tabs", async () => {
    const file = join(dir, "ext.drawio");
    writeFileSync(file, BASE_XML(node("a", "old", 40, 40)));
    const t1 = await openTab(browser, live.daemon, file);
    const t2 = await openTab(browser, live.daemon, file);
    writeFileSync(file, BASE_XML(node("z", "new", 60, 60) + node("y", "newer", 260, 60)));
    for (const t of [t1, t2]) {
      const cs = await until(() => cellsOf(t.page), (c) => c.some((x) => x.id === "z"), 5000);
      expect(cs.map((c) => c.id)).toEqual(["y", "z"]);
    }
    expect((await engineSpec(file)).pages[0].nodes.map((n) => n.id).sort()).toEqual(["y", "z"]);
    // a later agent patch builds on the new content and does not clobber it
    await patch(file, [{ op: "addNode", id: "q", label: "Q" }]);
    expect(readFileSync(file, "utf8")).toContain('id="z"');
    await t1.context.close();
    await t2.context.close();
  });
});

describe("auth", () => {
  it("editor without cookie cannot open the sync WebSocket; open code works once only", async () => {
    const file = join(dir, "auth.drawio");
    writeFileSync(file, BASE_XML(node("a", "A", 40, 40)));
    const wsStatus = (headers: Record<string, string>, q = `?file=${encodeURIComponent(file)}`) =>
      new Promise<number | "open">((res) => {
        const w = new WebSocket(`ws://127.0.0.1:${PORT}/sync${q}`, { headers });
        w.on("unexpected-response", (_rq, rs) => res(rs.statusCode ?? 0));
        w.on("open", () => { w.close(); res("open"); });
        w.on("error", () => {});
      });
    expect(await wsStatus({ origin: base() })).toBe(401);
    expect(await wsStatus({ origin: "http://evil.example", authorization: `Bearer ${live.daemon.token}` })).toBe(403);
    expect(await wsStatus({ authorization: `Bearer ${live.daemon.token}` })).toBe("open"); // non-browser client
    expect(await wsStatus({ authorization: `Bearer ${live.daemon.token}`, origin: base() }, "?file=relative.drawio")).toBe(400);

    // a browser that did not come through /open: editor loads, WS is refused, tab stays offline
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(`${base()}/index.html?file=${encodeURIComponent(file)}`);
    await page.waitForFunction(() => (window as any).pairdrawSync?.ui?.editor, null, { timeout: 30_000 });
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => (window as any).pairdrawSync.status)).toBe("offline");
    expect(await page.evaluate(() => (window as any).pairdrawSync.stats.fulls)).toBe(0);
    await ctx.close();

    const url = live.daemon.openUrl(file);
    const first = await fetch(url, { redirect: "manual" });
    expect(first.status).toBe(302);
    const cookie = first.headers.get("set-cookie")!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    const loc = first.headers.get("location")!;
    expect(loc).toMatch(/^\/index\.html\?offline=1&local=1&/);
    expect(loc).toContain(`file=${encodeURIComponent(file)}`);
    expect(loc).not.toMatch(/token|code=/);
    expect((await fetch(url, { redirect: "manual" })).status).toBe(403); // second use
    const kv = cookie.split(";")[0];
    expect(await wsStatus({ cookie: kv, origin: base() })).toBe("open");
    expect(await wsStatus({ cookie: kv })).toBe(401); // cookie alone needs a same-origin Origin
    expect(await wsStatus({ cookie: kv, origin: "http://evil.example" })).toBe(403);
  });

  it("MCP open_in_editor validates input and returns a one-time URL; the CLI shape matches", async () => {
    const bad: any = await mcp.callTool({ name: "open_in_editor", arguments: { file: "relative.drawio" } });
    expect(bad.isError).toBe(true);
    const bad2: any = await mcp.callTool({ name: "open_in_editor", arguments: { file: "/x/notes.txt" } });
    expect(bad2.isError).toBe(true);
    const ok: any = await mcp.callTool({ name: "open_in_editor", arguments: { file: join(dir, "m.drawio") } });
    const { url } = JSON.parse(ok.content[0].text);
    expect(url).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:${PORT}/open\\?code=[0-9a-f]{32}$`));
  });
});

describe("perf", () => {
  it("500-cell diagram: tab edit round trip", async () => {
    const file = join(dir, "big.drawio");
    let cells = "";
    for (let i = 0; i < 500; i++) cells += node(`n${i}`, `Node ${i}`, (i % 25) * 160, Math.floor(i / 25) * 100);
    writeFileSync(file, BASE_XML(cells));
    const { page, context } = await openTab(browser, live.daemon, file);
    expect((await cellsOf(page)).length).toBe(500);
    const samples: number[] = await page.evaluate(async () => {
      const S = (window as any).pairdrawSync;
      const g = S.ui.editor.graph;
      const out: number[] = [];
      for (let i = 0; i < 30; i++) {
        const before = S.stats.applied + S.stats.skipped;
        const t0 = performance.now();
        g.model.setValue(g.model.getCell(`n${i * 7}`), `Edited ${i}`);
        while (S.stats.applied + S.stats.skipped === before) await new Promise((r) => setTimeout(r, 1));
        out.push(performance.now() - t0);
        await new Promise((r) => setTimeout(r, 30));
      }
      return out;
    });
    const sorted = [...samples].sort((a, b) => a - b);
    const result = { cells: 500, n: samples.length, medianMs: +sorted[Math.floor(sorted.length / 2)].toFixed(1), p95Ms: +sorted[Math.ceil(sorted.length * 0.95) - 1].toFixed(1), maxMs: +sorted[sorted.length - 1].toFixed(1) };
    console.log("perf", JSON.stringify(result));
    writeFileSync(join(EVIDENCE, "perf.json"), JSON.stringify(result, null, 2));
    const engineHash = () => live.engine.sync!.snapshot(file).then((s) => s.hash);
    await until(async () => (await tabHash(page)) === (await engineHash()), (v) => v, 5000);
    expect(await tabHash(page)).toBe(await engineHash());
    await until(() => engineSpec(file), (s) => s.pages[0].nodes.find((n) => n.id === "n203")?.label === "Edited 29", 5000);
    expect(result.p95Ms).toBeLessThan(1000);
    await context.close();
  });
});
