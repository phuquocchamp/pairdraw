import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMcpServer, DaemonClient } from "../../../packages/mcp/src/index.ts";
import { launch, openTab, startLive, tmpDir, until } from "./live-helpers.ts";

const EVIDENCE = fileURLToPath(new URL("../../../evidence/H3-activity/", import.meta.url));
mkdirSync(EVIDENCE, { recursive: true });
const dir = realpathSync(tmpDir("act"));
let browser: Browser;
let live: Awaited<ReturnType<typeof startLive>>;
beforeAll(async () => {
  browser = await launch();
  live = await startLive(4828);
});
afterAll(async () => {
  await browser?.close();
  await live?.stop();
});

const XML = (cells: string) =>
  `<mxfile><diagram id="p1" name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel></diagram></mxfile>`;
const node = (id: string, label: string, x: number, y: number) =>
  `<mxCell id="${id}" value="${label}" style="rounded=1;whiteSpace=wrap;html=1;" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="120" height="60" as="geometry"/></mxCell>`;
const DOC = XML(node("a", "Alpha", 60, 60) + node("b", "Beta", 260, 60) + node("c", "Gamma", 460, 60));

async function mcpFor(home: string, name: string) {
  const server = createMcpServer(new DaemonClient({ home }), "act-session");
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  const c = new Client({ name, version: "0" });
  await c.connect(a);
  return c;
}

const rows = (page: Page) => page.locator(".dg-act-row");
const rowTexts = (page: Page) => rows(page).evaluateAll((els) => els.map((e) => (e as HTMLElement).innerText.replace(/\n/g, " | ")));
const open = (page: Page) => page.locator(".dg-act").isVisible();
const canvasWidth = (page: Page) => page.locator(".geDiagramContainer").evaluate((e) => e.getBoundingClientRect().width);

describe("activity sidebar", () => {
  it("is a tab of the format panel, toggled by the tab itself and Cmd/Ctrl+Shift+X", async () => {
    const file = join(dir, "toggle.drawio");
    writeFileSync(file, DOC);
    const { page, context } = await openTab(browser, live.daemon, file);
    const full = await canvasWidth(page);
    const tab = page.locator(".geFormatContainer .dg-act-tab");
    const active = () => page.locator(".geFormatContainer .geActiveFormatTitle").evaluateAll((els) => els.map((e) => (e as HTMLElement).innerText));
    expect(await open(page)).toBe(false);
    expect(await page.locator(".geFormatContainer .geFormatTitle").evaluateAll((els) => els.map((e) => (e as HTMLElement).innerText))).toEqual(["Diagram", "Style", "Activity"]);
    expect(await page.locator(".dg-right .dg-act-btn").count()).toBe(0); // no header button, the tab is the entry point

    await tab.click();
    expect(await open(page)).toBe(true);
    expect(await tab.getAttribute("aria-selected")).toBe("true");
    expect(await active()).toEqual(["Activity"]);
    expect(await page.locator(".dg-act").evaluate((e) => e.closest(".geFormatContainer") != null)).toBe(true);
    expect(await canvasWidth(page)).toBe(full); // no extra column

    // a selection change rebuilds drawio's tabs: Activity stays open
    await page.evaluate(() => { const g = (window as any).pairdrawSync.ui.editor.graph; g.setSelectionCell(g.model.getCell("a")); });
    await until(() => active(), (a) => a.length === 1 && a[0] === "Activity");
    expect(await page.locator(".geFormatContainer .geFormatTitle").evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetWidth > 0).map((e) => (e as HTMLElement).innerText))).toEqual(["Style", "Text", "Arrange", "Activity"]);
    expect(await open(page)).toBe(true);

    // clicking another tab closes Activity, also the one drawio still holds as current
    await page.locator(".geFormatContainer .geFormatTitle", { hasText: "Arrange" }).click();
    expect(await open(page)).toBe(false);
    expect(await active()).toEqual(["Arrange"]);
    expect(await tab.getAttribute("aria-selected")).toBe("false");
    await tab.click();
    expect(await open(page)).toBe(true);
    await page.locator(".geFormatContainer .geFormatTitle", { hasText: "Arrange" }).click();
    expect(await active()).toEqual(["Arrange"]);
    expect(await page.locator(".geFormatContainer > .geFormatContent").evaluateAll((els) => els.filter((e) => (e as HTMLElement).style.display !== "none").length)).toBe(1);

    await page.keyboard.press("ControlOrMeta+Shift+X");
    expect(await open(page)).toBe(true);
    await page.keyboard.press("ControlOrMeta+Shift+X");
    expect(await open(page)).toBe(false);
    expect(await active()).toEqual(["Arrange"]);

    // with the format panel closed, the shortcut opens it on the Activity tab
    await page.evaluate(() => (window as any).pairdrawSync.ui.toggleFormatPanel(false));
    await until(() => page.evaluate(() => (window as any).pairdrawSync.ui.isFormatPanelVisible()), (v) => v === false);
    expect(await until(() => page.locator(".dg-fmt-split").isVisible(), (v) => v === false)).toBe(false); // after the close transition
    await page.keyboard.press("ControlOrMeta+Shift+X");
    expect(await until(() => open(page), (v) => v === true)).toBe(true);
    await context.close();
  });

  it("resizes the format panel by dragging its left edge, keeps the width, and resets on double-click", async () => {
    const file = join(dir, "resize.drawio");
    writeFileSync(file, DOC);
    const { page, context } = await openTab(browser, live.daemon, file);
    const fmtWidth = () => page.locator(".geFormatContainer").evaluate((e) => e.getBoundingClientRect().width);
    expect(await fmtWidth()).toBe(240);
    const full = await canvasWidth(page);
    const split = page.locator(".dg-fmt-split");
    const box = (await split.boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + 200;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 100, y, { steps: 5 });
    await page.mouse.up();
    expect(await fmtWidth()).toBe(340);
    expect(await until(() => canvasWidth(page), (w) => w === full - 100)).toBe(full - 100);
    expect(await page.evaluate(() => localStorage.getItem("pairdraw.formatWidth"))).toBe("340");

    // clamped: never below 240, never above half the window
    await page.mouse.move(x - 100, y);
    await page.mouse.down();
    await page.mouse.move(x + 400, y, { steps: 5 });
    await page.mouse.up();
    expect(await fmtWidth()).toBe(240);
    const b2 = (await split.boundingBox())!;
    await page.mouse.move(b2.x + 4, y);
    await page.mouse.down();
    await page.mouse.move(b2.x - 2000, y, { steps: 5 });
    await page.mouse.up();
    expect(await fmtWidth()).toBe(640);

    // kept after a reload
    await page.reload();
    await page.locator(".dg-fmt-split").waitFor();
    expect(await until(() => fmtWidth(), (w) => w === 640)).toBe(640);

    await page.locator(".geFormatContainer .dg-act-tab").click();
    await page.screenshot({ path: join(EVIDENCE, "activity-tab-wide.png") });
    await page.locator(".dg-fmt-split").dblclick();
    expect(await fmtWidth()).toBe(240);
    expect(await page.evaluate(() => localStorage.getItem("pairdraw.formatWidth"))).toBeNull();
    await context.close();
  });

  it("widens drawio's own format panel controls with the panel, and restores them at 240px", async () => {
    const file = join(dir, "fit.drawio");
    writeFileSync(file, DOC);
    const { page, context } = await openTab(browser, live.daemon, file);
    const layout = () => page.evaluate(() => {
      const c = [...document.querySelectorAll<HTMLElement>(".geFormatContainer > .geFormatContent")].find((e) => e.id !== "dg-act" && e.style.display !== "none")!;
      const box = c.getBoundingClientRect();
      const right = (e: Element | null) => Math.round(box.right - e!.getBoundingClientRect().right);
      return {
        styles: [...c.querySelectorAll("*")].map((e) => e.getAttribute("style") ?? "").join("|"),
        button: right(c.querySelector("button.geFullWidthElement")), // Edit Data...: full width
        color: right(c.querySelector(".geColorBtn")), // the grid color: right-aligned
        checkbox: Math.round(c.querySelector("input[type=checkbox]")!.getBoundingClientRect().left - box.left), // stays left
      };
    });
    const base = await layout();
    const box = (await page.locator(".dg-fmt-split").boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + 200;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 200, y, { steps: 5 });
    await page.mouse.up();
    const wide = await until(() => layout(), (l) => l.button === base.button && l.color === base.color);
    expect(wide.button).toBe(base.button);
    expect(wide.color).toBe(base.color);
    expect(wide.checkbox).toBe(base.checkbox);
    await page.locator(".geFormatContainer").screenshot({ path: join(EVIDENCE, "format-panel-wide.png") });
    await page.locator(".dg-fmt-split").dblclick();
    expect(await until(() => layout(), (l) => l.styles === base.styles)).toEqual(base);
    await context.close();
  });

  it("shows MCP calls live as agent (client name in the tooltip), with summary, errors in red, reads muted and hideable, and rows select cells", async () => {
    const file = join(dir, "feed.drawio");
    writeFileSync(file, DOC);
    const mcp = await mcpFor(live.home, "claude-test");
    const { page, context } = await openTab(browser, live.daemon, file);
    await page.locator(".geFormatContainer .dg-act-tab").click();
    expect(await page.locator(".dg-act-empty").innerText()).toBe("No activity yet");

    const t0 = Date.now();
    await mcp.callTool({ name: "patch_diagram", arguments: { file, ops: [{ op: "addNode", id: "n1", label: "One" }, { op: "addNode", id: "n2", label: "Two" }, { op: "update", id: "a", label: "A2" }, { op: "layout", algorithm: "verticalflow" }] } });
    const first = await until(() => rowTexts(page), (t) => t.length >= 1, 1000);
    expect(Date.now() - t0).toBeLessThan(1000 + 1500); // call itself included
    expect(first[0]).toMatch(/^\d\d:\d\d:\d\d \| agent \| patch_diagram \| \d+(\.\d)? m?s/);
    expect(first[0]).toContain("addNode 2, update 1, layout verticalflow");
    const row = rows(page).first();
    expect(await row.getAttribute("data-source")).toBe("mcp");
    expect(await row.locator(".dg-act-client").getAttribute("title")).toBe("claude-test");

    // error patch: red text with the message
    await mcp.callTool({ name: "patch_diagram", arguments: { file, ops: [{ op: "update", id: "does-not-exist", label: "x" }] } });
    await until(() => rows(page).count(), (n) => n >= 2, 1000);
    const err = rows(page).first();
    expect(await err.getAttribute("data-ok")).toBe("false");
    const msg = await err.locator(".dg-act-error").innerText();
    expect(msg.length).toBeGreaterThan(0);
    expect(await err.locator(".dg-act-error").evaluate((e) => getComputedStyle(e).color)).toBe("rgb(209, 52, 56)");

    // reads are muted and can be hidden
    await mcp.callTool({ name: "get_diagram", arguments: { file } });
    await until(() => rows(page).count(), (n) => n >= 3, 1000);
    const read = rows(page).first();
    expect(await read.getAttribute("data-read")).toBe("true");
    const normal = rows(page).nth(1);
    const colorOf = (l: ReturnType<typeof rows>) => l.evaluate((e) => getComputedStyle(e).color);
    expect(await colorOf(read)).not.toBe(await colorOf(normal));
    expect(await read.locator(".dg-act-tool").innerText()).toBe("get_diagram");
    expect(await read.locator(".dg-act-summary").innerText()).toMatch(/^\d+ nodes, \d+ edges$/);
    await page.locator(".dg-act-head .dg-act-btn").click(); // Hide reads
    expect(await rows(page).count()).toBe(2);
    expect((await rowTexts(page)).join("\n")).not.toContain("get_diagram");
    await page.locator(".dg-act-head .dg-act-btn").click();
    expect(await rows(page).count()).toBe(3);

    // a tab edit is recorded with source "tab"
    await page.evaluate(() => {
      const g = (window as any).pairdrawSync.ui.editor.graph;
      g.model.setValue(g.model.getCell("c"), "Renamed");
    });
    await until(() => rows(page).first().getAttribute("data-source"), (s) => s === "tab", 2000);
    const edit = rows(page).first();
    expect(await edit.getAttribute("data-source")).toBe("tab");
    expect(await edit.locator(".dg-act-client").innerText()).toBe("tab");
    expect(await edit.locator(".dg-act-summary").innerText()).toBe("update 1");

    // clicking a row with ids selects those cells
    await edit.click();
    expect(await page.evaluate(() => (window as any).pairdrawSync.ui.editor.graph.getSelectionCells().map((c: any) => c.id))).toEqual(["c"]);
    await rows(page).nth(3).click(); // the first patch: n1, n2, a, layout has none
    const sel: string[] = await page.evaluate(() => (window as any).pairdrawSync.ui.editor.graph.getSelectionCells().map((c: any) => c.id).sort());
    expect(sel).toEqual(["a", "n1", "n2"]);

    // a second tab gets the backlog with its first sync
    const t2 = await openTab(browser, live.daemon, file);
    await t2.page.locator(".geFormatContainer .dg-act-tab").click();
    expect(await rows(t2.page).count()).toBe(4);
    await t2.context.close();

    await page.screenshot({ path: join(EVIDENCE, "activity-sidebar.png") });
    await mcp.close();
    await context.close();

    const dark = await openTab(browser, live.daemon, file, "dark");
    await dark.page.locator(".geFormatContainer .dg-act-tab").click();
    await dark.page.waitForTimeout(500);
    await dark.page.screenshot({ path: join(EVIDENCE, "activity-sidebar-dark.png") });
    await dark.context.close();
  });

  it("renders a hostile summary as text and shows a pending call with the live dot", async () => {
    const file = join(dir, "hostile.drawio");
    writeFileSync(file, DOC);
    const mcp = await mcpFor(live.home, '<b onmouseover="window.__pwned=1">evil</b>');
    const { page, context } = await openTab(browser, live.daemon, file);
    await page.locator(".geFormatContainer .dg-act-tab").click();
    const hostile = '<img src=x onerror="window.__pwned=1"> <script>window.__pwned=1</script>';
    await mcp.callTool({ name: "add_note", arguments: { file, text: hostile, ids: ["a"] } });
    await until(() => rows(page).count(), (n) => n >= 1, 1000);
    expect(await rows(page).first().locator(".dg-act-summary").innerText()).toBe(hostile);
    expect(await rows(page).first().locator(".dg-act-client").getAttribute("title")).toBe('<b onmouseover="window.__pwned=1">evil</b>');
    expect(await page.locator(".dg-act img, .dg-act script, .dg-act b").count()).toBe(0);
    expect(await page.evaluate(() => (window as any).__pwned)).toBeUndefined();

    // pending row and live dot, driven by a start entry that has no end yet
    await page.evaluate(() => {
      const S = (window as any).pairdrawSync;
      S.activity.push({ id: "p", at: Date.now(), source: "mcp", client: "c", tool: "patch_diagram", pending: true, ms: null, ok: null, summary: "addNode 1", ids: [] });
      S.emit("activity", S.activity);
    });
    expect(await page.locator(".dg-act .dg-act-live").getAttribute("data-live")).toBe("true");
    expect(await page.locator(".dg-act-tab .dg-act-live").getAttribute("data-live")).toBe("true");
    expect(await rows(page).first().locator(".dg-act-ms").innerText()).toBe("running");
    expect(await page.locator(".dg-act .dg-act-live").evaluate((e) => getComputedStyle(e).animationName)).toBe("dg-pulse");
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await page.locator(".dg-act .dg-act-live").evaluate((e) => getComputedStyle(e).animationName)).toBe("none");
    await mcp.close();
    await context.close();
  });
});
