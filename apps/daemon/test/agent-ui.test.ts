import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Browser } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMcpServer, DaemonClient } from "../../../packages/mcp/src/index.ts";
import { cellsOf, center, launch, openTab, startLive, tabHash, tmpDir, until } from "./live-helpers.ts";

const EVIDENCE = fileURLToPath(new URL("../../../evidence/I6-requests-review/", import.meta.url));
const dir = realpathSync(tmpDir("agui"));
let browser: Browser;
let live: Awaited<ReturnType<typeof startLive>>;
let mcp: Client;
beforeAll(async () => {
  browser = await launch();
  live = await startLive(4836);
  const server = createMcpServer(new DaemonClient({ home: live.home }), "agui-session");
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  mcp = new Client({ name: "agui-test", version: "0" });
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

describe("requests from the canvas", () => {
  it("Cmd/Ctrl+K sends a request about the selection; the agent takes it and answers it with a note", async () => {
    const file = join(dir, "ask.drawio");
    writeFileSync(file, XML(node("a", "Alpha", 60, 60) + node("b", "Beta", 300, 60)));
    const { page, context } = await openTab(browser, live.daemon, file);
    const a = await center(page, "a");
    await page.mouse.click(a.x, a.y);
    await page.keyboard.press("ControlOrMeta+k");
    await until(() => page.locator(".dg-ask").isVisible(), (v) => v);
    expect(await page.locator(".dg-ask-scope").innerText()).toBe("1 selected: Alpha");
    await page.keyboard.type("Split this into two services");
    await page.screenshot({ path: join(EVIDENCE, "ask-dialog.png") });
    await page.keyboard.press("Enter");
    expect(await page.locator(".dg-ask").isVisible()).toBe(false);
    expect(await page.locator(".dg-toast").innerText()).toBe("Sent to the agent");

    const got = await until(() => tool("get_requests", { file }), (r) => r.requests.length === 1);
    expect(got.requests[0]).toMatchObject({ text: "Split this into two services", ids: ["a"], page: "p1", status: "open", file });
    expect((await tool("get_requests", { file })).requests).toEqual([]); // taken
    expect((await tool("get_requests", {})).requests).toEqual([]);

    await until(() => page.evaluate(() => (window as any).pairdrawSync.requests[0]?.status), (s) => s === "taken");
    await tool("add_note", { file, text: "Split into a1 and a2", ids: ["a"], request: got.requests[0].id });
    await until(() => page.evaluate(() => (window as any).pairdrawSync.requests[0]?.status), (s) => s === "done");
    await page.keyboard.press("ControlOrMeta+k");
    expect(await page.locator(".dg-ask-item").first().innerText()).toMatch(/^Done\s+Split this into two services$/);
    await page.keyboard.press("Escape");
    await expect(tool("add_note", { file, text: "x", request: "nope" })).rejects.toThrow(/unknown request/);

    // A whole-diagram request with nothing selected, peeked twice, and kept across a reconnect of the tab.
    await page.mouse.click(1000, 700);
    await page.keyboard.press("ControlOrMeta+k");
    expect(await page.locator(".dg-ask-scope").innerText()).toBe("Whole diagram");
    await page.keyboard.type("Use AWS icons");
    await page.keyboard.press("Enter");
    const peek = await until(() => tool("get_requests", { file, peek: true }), (r) => r.requests.length === 1);
    expect(peek.requests[0]).toMatchObject({ text: "Use AWS icons", ids: [] });
    expect((await tool("get_requests", { peek: true })).requests).toHaveLength(1);
    await context.close();
  });
});

describe("review of agent changes", () => {
  it("highlights each agent patch; Alt+Backspace rejects the focused one into the file, Alt+Enter accepts the rest", async () => {
    const file = join(dir, "review.drawio");
    writeFileSync(file, XML(node("a", "Alpha", 60, 60) + node("b", "Beta", 300, 60)));
    const { page, context } = await openTab(browser, live.daemon, file);
    await tool("patch_diagram", { file, ops: [{ op: "addNode", id: "c", label: "Cache", geometry: { x: 60, y: 200, w: 120, h: 60 } }, { op: "update", id: "a", label: "Alpha API" }] });
    await until(() => page.locator(".dg-review").isVisible(), (v) => v);
    expect(await page.locator(".dg-review span").nth(1).innerText()).toBe("Agent change 1 of 1: 2 cells");
    await tool("patch_diagram", { file, ops: [{ op: "addNode", id: "d", label: "Queue", geometry: { x: 300, y: 200, w: 120, h: 60 } }] });
    await until(() => page.locator(".dg-review span").nth(1).innerText(), (t) => t === "Agent change 2 of 2: 1 cell");
    await page.screenshot({ path: join(EVIDENCE, "review-bar.png") });
    // Top right of the canvas: below the tool group when there is no room beside it, else in the same row.
    const box = async (sel: string) => (await page.locator(sel).boundingBox())!;
    const gap = async () => (await box(".dg-review")).y - (await box(".dg-tools")).y;
    const rightInset = async () => { const c = await box(".geDiagramContainer"), b = await box(".dg-review"); return Math.round(c.x + c.width - b.x - b.width); };
    expect(await until(gap, (y) => y >= 45)).toBeGreaterThanOrEqual(45);
    const inset = await rightInset();
    expect(inset).toBeGreaterThanOrEqual(10);
    await page.setViewportSize({ width: 1920, height: 900 });
    expect(Math.abs(await until(gap, (y) => Math.abs(y) <= 2))).toBeLessThanOrEqual(2);
    expect(await rightInset()).toBe(inset);
    const [t, b] = [await box(".dg-tools"), await box(".dg-review")];
    expect(b.x).toBeGreaterThanOrEqual(t.x + t.width + 10);
    await page.screenshot({ path: join(EVIDENCE, "review-bar-wide.png") });
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.mouse.click(1000, 700); // focus the canvas
    await page.keyboard.press("Alt+Backspace");
    const cells = await until(() => cellsOf(page), (c) => !c.some((x) => x.id === "d"));
    expect(cells.map((x) => `${x.id}:${x.value}`)).toEqual(["a:Alpha API", "b:Beta", "c:Cache"]);
    const text = await until(() => readFileSync(file, "utf8"), (x) => !x.includes('id="d"'), 8000);
    expect(text).toContain("Cache");
    expect(await page.locator(".dg-review span").nth(1).innerText()).toBe("Agent change 1 of 1: 2 cells");
    const h = (await live.engine.sync!.snapshot(file)).hash;
    expect(await until(() => tabHash(page), (x) => x === h)).toBe(h);

    await page.keyboard.press("Alt+Enter");
    expect(await page.locator(".dg-review").isVisible()).toBe(false);
    expect(readFileSync(file, "utf8")).toContain("Alpha API");
    const versions = (await tool("list_versions", { file })).versions.map((v: any) => v.author);
    expect(versions.slice(0, 3)).toEqual(["tab", "agent", "agent"]); // the reject is saved like an edit in the editor
    await context.close();
  });

  it("rejecting an earlier patch also rejects the later ones that may build on it: no dangling edge", async () => {
    const file = join(dir, "cascade.drawio");
    writeFileSync(file, XML(node("a", "Alpha", 60, 60)));
    const { page, context } = await openTab(browser, live.daemon, file);
    await tool("patch_diagram", { file, ops: [{ op: "addNode", id: "c", label: "Cache", geometry: { x: 60, y: 200, w: 120, h: 60 } }] });
    await tool("patch_diagram", { file, ops: [{ op: "addEdge", id: "e1", source: "c", target: "a" }] });
    await until(() => page.locator(".dg-review span").nth(1).innerText(), (t) => t === "Agent change 2 of 2: 1 cell");
    await page.mouse.click(1000, 700);
    await page.keyboard.press("[");
    expect(await page.locator(".dg-review span").nth(1).innerText()).toBe("Agent change 1 of 2: 1 cell");
    await page.keyboard.press("Alt+Backspace");
    await until(() => cellsOf(page), (c) => c.map((x) => x.id).join() === "a");
    expect(await page.locator(".dg-review").isVisible()).toBe(false);
    const text = await until(() => readFileSync(file, "utf8"), (x) => !x.includes('id="c"') && !x.includes('id="e1"'), 8000);
    expect(text).not.toMatch(/source="c"|target="c"/);
    const spec = await tool("get_diagram", { file });
    const ids = new Set(spec.pages[0].nodes.map((n: any) => n.id));
    for (const e of spec.pages[0].edges) for (const end of [e.source, e.target]) expect(end === null || ids.has(end)).toBe(true);
    await context.close();
  });
});
