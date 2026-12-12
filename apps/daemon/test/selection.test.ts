import { realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Browser } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMcpServer, DaemonClient } from "../../../packages/mcp/src/index.ts";
import { center, launch, openTab, startLive, tmpDir, until } from "./live-helpers.ts";

const dir = realpathSync(tmpDir("sel"));
let browser: Browser;
let live: Awaited<ReturnType<typeof startLive>>;
let mcp: Client;
beforeAll(async () => {
  browser = await launch();
  live = await startLive(4830);
  const server = createMcpServer(new DaemonClient({ home: live.home }), "sel-session");
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  mcp = new Client({ name: "sel-test", version: "0" });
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
const edge = `<mxCell id="e1" value="calls" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>`;
const sel = async (file: string) => JSON.parse(((await mcp.callTool({ name: "get_selection", arguments: { file } })) as any).content[0].text);

describe("get_selection", () => {
  it("reports no tab when no editor is open", async () => {
    const file = join(dir, "none.drawio");
    writeFileSync(file, XML(node("a", "Alpha", 60, 60)));
    const r = await sel(file);
    expect(r).toMatchObject({ tabs: 0, ids: [], cells: [], page: null });
  });

  it("returns the cells the user clicked in the tab, with their spec entries, and empty after a click on the canvas", async () => {
    const file = join(dir, "s.drawio");
    writeFileSync(file, XML(node("a", "Alpha", 60, 60) + node("b", "Beta", 300, 60) + edge));
    const { page } = await openTab(browser, live.daemon, file);
    expect((await sel(file)).tabs).toBe(1);

    const a = await center(page, "a");
    await page.mouse.click(a.x, a.y);
    let r = await until(() => sel(file), (v) => v.ids.length === 1);
    expect(r.ids).toEqual(["a"]);
    expect(r.page).toBe("p1");
    expect(r.cells).toEqual([{ kind: "node", id: "a", label: "Alpha", shape: "rounded", geometry: { x: 60, y: 60, w: 120, h: 60 } }]);

    const b = await center(page, "b");
    await page.keyboard.down("Shift");
    await page.mouse.click(b.x, b.y);
    await page.keyboard.up("Shift");
    r = await until(() => sel(file), (v) => v.ids.length === 2);
    expect(r.ids.sort()).toEqual(["a", "b"]);

    await page.keyboard.press("ControlOrMeta+a");
    r = await until(() => sel(file), (v) => v.ids.length === 3);
    expect(r.cells.find((c: any) => c.id === "e1")).toEqual({ kind: "edge", id: "e1", source: "a", target: "b", label: "calls" });

    await page.mouse.click(1000, 700);
    r = await until(() => sel(file), (v) => v.ids.length === 0);
    expect(r).toMatchObject({ tabs: 1, ids: [], cells: [] });

    await page.mouse.click(a.x, a.y);
    await until(() => sel(file), (v) => v.ids.length === 1);
    await page.context().close();
    r = await until(() => sel(file), (v) => v.tabs === 0);
    expect(r).toMatchObject({ tabs: 0, ids: [] }); // a closed tab's selection is forgotten
  });

  it("with two tabs, the most recent selection wins", async () => {
    const file = join(dir, "two.drawio");
    writeFileSync(file, XML(node("a", "Alpha", 60, 60) + node("b", "Beta", 300, 60)));
    const t1 = await openTab(browser, live.daemon, file);
    const t2 = await openTab(browser, live.daemon, file);
    const a = await center(t1.page, "a");
    await t1.page.mouse.click(a.x, a.y);
    await until(() => sel(file), (v) => v.ids[0] === "a");
    const b = await center(t2.page, "b");
    await t2.page.mouse.click(b.x, b.y);
    const r = await until(() => sel(file), (v) => v.ids[0] === "b");
    expect(r).toMatchObject({ tabs: 2, ids: ["b"] });
    await t1.context.close();
    await t2.context.close();
  });
});
