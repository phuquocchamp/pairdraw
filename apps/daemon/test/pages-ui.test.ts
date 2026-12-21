// edit_pages through MCP with a tab open: the tab gets the new page tabs live, keeps its own page, and can reject them.
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMcpServer, DaemonClient } from "../../../packages/mcp/src/index.ts";
import { launch, openTab, startLive, tabHash, tmpDir, until } from "./live-helpers.ts";

const dir = realpathSync(tmpDir("pgui"));
let browser: Browser;
let live: Awaited<ReturnType<typeof startLive>>;
let mcp: Client;
beforeAll(async () => {
  browser = await launch();
  live = await startLive(4838);
  const server = createMcpServer(new DaemonClient({ home: live.home }), "pgui-session");
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  mcp = new Client({ name: "pgui-test", version: "0" });
  await mcp.connect(a);
});
afterAll(async () => {
  await browser?.close();
  await live?.stop();
});

const XML = `<mxfile><diagram id="p1" name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>`;
const call = async (name: string, args: Record<string, unknown>) => {
  const r: any = await mcp.callTool({ name, arguments: args });
  return { error: !!r.isError, body: JSON.parse(r.content[0].text) };
};
const tabPages = (page: Page) =>
  page.evaluate(() => (window as any).diagentUi.pages.map((p: any) => `${p.getId()}:${p.getName()}`).join(","));

describe("edit_pages", () => {
  it("adds a page in the open tab, the agent draws on it, the tab stays on its page, reject takes it back", async () => {
    const file = join(dir, "pages.drawio");
    writeFileSync(file, XML);
    const { page, context } = await openTab(browser, live.daemon, file);

    const r = await call("edit_pages", { file, ops: [{ op: "addPage", id: "p2", name: "Login flow" }] });
    expect(r.error).toBe(false);
    expect(r.body.pages).toEqual([{ id: "p1", name: "Page-1" }, { id: "p2", name: "Login flow" }]);
    expect((await call("patch_diagram", { file, page: "Login flow", ops: [{ op: "addNode", id: "n", label: "Start" }] })).error).toBe(false);

    expect(await until(() => tabPages(page), (t) => t === "p1:Page-1,p2:Login flow")).toBe("p1:Page-1,p2:Login flow");
    expect(await page.locator(".geTabContainer").innerText()).toContain("Login flow");
    expect(await page.locator(".dg-review span").nth(1).innerText()).toMatch(/^Agent change 2 of 2:/);
    await page.mouse.click(1000, 700);
    await page.keyboard.press("[");
    expect(await page.locator(".dg-review span").nth(1).innerText()).toBe("Agent change 1 of 2: 1 page");
    expect(await page.evaluate(() => (window as any).diagentUi.currentPage.getId())).toBe("p1");
    const h = (await live.engine.sync!.snapshot(file)).hash;
    expect(await until(() => tabHash(page), (x) => x === h)).toBe(h);
    expect(await until(() => readFileSync(file, "utf8"), (x) => x.includes('name="Login flow"'), 8000)).toContain('name="Login flow"');

    // Reject the page change and so the node drawn on it after.
    await page.keyboard.press("Alt+Backspace");
    expect(await until(() => tabPages(page), (t) => t === "p1:Page-1")).toBe("p1:Page-1");
    expect(await until(() => readFileSync(file, "utf8"), (x) => !x.includes("Login flow"), 8000)).not.toContain("Login flow");
    await context.close();
  });

  it("a bad op is an MCP error and changes nothing", async () => {
    const file = join(dir, "bad.drawio");
    writeFileSync(file, XML);
    const r = await call("edit_pages", { file, ops: [{ op: "removePage", page: "p1" }] });
    expect(r.error).toBe(true);
    expect(r.body.error).toMatch(/last page/);
    expect(readFileSync(file, "utf8")).toBe(XML);
  });
});
