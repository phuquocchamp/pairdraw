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

  it("shows MCP calls live with what was done and the tool, errors in red, reads muted, filters, and rows that open to details", async () => {
    const file = join(dir, "feed.drawio");
    writeFileSync(file, DOC);
    const mcp = await mcpFor(live.home, "claude-test");
    const { page, context } = await openTab(browser, live.daemon, file);
    await page.locator(".geFormatContainer .dg-act-tab").click();
    expect(await page.locator(".dg-act-empty").innerText()).toBe("No activity yet");

    const t0 = Date.now();
    await mcp.callTool({ name: "patch_diagram", arguments: { file, ops: [{ op: "addNode", id: "n1", label: "One" }, { op: "addNode", id: "n2", label: "Two" }, { op: "update", id: "a", label: "A2" }, { op: "layout", algorithm: "verticalflow" }] } });
    const first = await until(() => rowTexts(page), (t) => t.length >= 1 && !t[0].startsWith("Running"), 1000);
    expect(Date.now() - t0).toBeLessThan(1000 + 1500); // call itself included
    expect(first[0]).toMatch(/^Added 2 nodes, updated 1 cell, ran the layout \| patch_diagram$/);
    expect(await page.locator(".dg-act-minute").first().innerText()).toMatch(/^\d\d:\d\d$/);
    const row = rows(page).first();
    expect(await row.getAttribute("data-source")).toBe("mcp");
    await row.click();
    const more = page.locator(".dg-act-more");
    expect(await more.locator(".dg-act-time").innerText()).toMatch(/^\d\d:\d\d:\d\d$/);
    expect(await more.locator(".dg-act-ms").innerText()).toMatch(/^\d+(\.\d)? m?s$/);
    expect(await more.locator(".dg-act-client").innerText()).toBe("claude-test");
    expect(await more.locator(".dg-act-label").allInnerTexts()).toEqual(["Added 2", "Updated 1"]);
    expect(await more.locator(".dg-act-names").allInnerTexts()).toEqual(["One, Two", "A2"]);

    // error patch: red text with the message
    await mcp.callTool({ name: "patch_diagram", arguments: { file, ops: [{ op: "update", id: "does-not-exist", label: "x" }] } });
    await until(() => rowTexts(page), (t) => t.length >= 2 && !t[0].startsWith("Running"), 1000);
    const err = rows(page).first();
    expect(await err.getAttribute("data-ok")).toBe("false");
    await err.click();
    const errorText = page.locator(".dg-act-more .dg-act-error");
    const msg = await errorText.innerText();
    expect(msg.length).toBeGreaterThan(0);
    expect(await errorText.evaluate((e) => getComputedStyle(e).color)).toBe("rgb(209, 52, 56)");

    // reads are muted and can be hidden
    await mcp.callTool({ name: "get_diagram", arguments: { file } });
    await until(() => rowTexts(page), (t) => t.length >= 3 && !t[0].startsWith("Running"), 1000);
    const read = rows(page).first();
    expect(await read.getAttribute("data-read")).toBe("true");
    const normal = rows(page).nth(1);
    const colorOf = (l: ReturnType<typeof rows>) => l.locator(".dg-act-did").evaluate((e) => getComputedStyle(e).color);
    expect(await colorOf(read)).not.toBe(await colorOf(normal));
    expect(await read.locator(".dg-act-tool").innerText()).toBe("get_diagram");
    expect(await read.locator(".dg-act-did").innerText()).toMatch(/^Read \d+ nodes, \d+ edges$/);
    const show = (name: string) => page.locator(".dg-act-filter button", { hasText: name }).click();
    await show("Changes");
    expect(await rowTexts(page)).toEqual([first[0]]);
    await show("Reads");
    expect(await rows(page).locator(".dg-act-tool").allInnerTexts()).toEqual(["get_diagram"]);
    await show("Errors");
    expect(await rowTexts(page)).toEqual(["Failed: update 1 | patch_diagram"]);
    await show("All");
    expect(await rows(page).count()).toBe(3);

    // a tab edit is recorded with source "tab"
    await page.evaluate(() => {
      const g = (window as any).pairdrawSync.ui.editor.graph;
      g.model.setValue(g.model.getCell("c"), "Renamed");
    });
    await until(() => rows(page).first().getAttribute("data-source"), (s) => s === "tab", 2000);
    const edit = rows(page).first();
    expect(await edit.getAttribute("data-source")).toBe("tab");
    expect(await edit.locator(".dg-act-did").innerText()).toBe("You updated 1 cell");

    // the details of a row with ids select those cells
    await edit.click();
    expect(await page.locator(".dg-act-names").innerText()).toBe("Renamed");
    await page.locator(".dg-act-select").click();
    expect(await page.evaluate(() => (window as any).pairdrawSync.ui.editor.graph.getSelectionCells().map((c: any) => c.id))).toEqual(["c"]);
    await rows(page).nth(3).click(); // the first patch: n1, n2, a, layout has none
    await page.locator(".dg-act-select").click();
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

  it("Show on canvas highlights an entry's cells, dims the rest, fits them in view, and leaves the file alone", async () => {
    const file = join(dir, "show.drawio");
    writeFileSync(file, DOC);
    const mcp = await mcpFor(live.home, "claude-test");
    const table = (id: string, x: number, y: number, rows: string[]) => [
      { op: "addNode", id, label: id, geometry: { x, y, w: 200, h: 30 + 30 * rows.length }, style: { shape: "swimlane", startSize: "30", childLayout: "stackLayout", horizontalStack: "0", horizontal: "1", html: "1" } },
      ...rows.map((r, i) => ({ op: "addNode", id: `${id}.${i}`, label: r, parent: id, geometry: { x: 0, y: 30 + 30 * i, w: 200, h: 30 }, style: { shape: "text", strokeColor: "none", fillColor: "none", html: "1" } })),
    ];
    const patch = async (ops: object[]) => {
      const r: any = await mcp.callTool({ name: "patch_diagram", arguments: { file, ops } });
      expect(r.isError, r.content[0].text).toBeFalsy();
    };
    await patch([...table("users", 100, 300, ["PK id: uuid"]), ...table("orders", 1900, 1500, ["PK id: uuid", "FK user_id: uuid"])]);
    await patch([{ op: "addEdge", id: "fk", source: "orders.1", target: "users.0" }]);

    const shots = async (scheme: "light" | "dark", shot: string) => {
      const { page, context } = await openTab(browser, live.daemon, file, scheme);
      await page.locator(".geFormatContainer .dg-act-tab").click();
      const opacity = (id: string) => page.evaluate((i) => { const g = (window as any).pairdrawSync.ui.editor.graph; return g.view.getState(g.model.getCell(i)).shape.node.style.opacity; }, id);
      const inView = (id: string) => page.evaluate((i) => {
        const g = (window as any).pairdrawSync.ui.editor.graph, s = g.view.getState(g.model.getCell(i)), c = g.container;
        return s.x >= c.scrollLeft && s.y >= c.scrollTop && s.x + s.width <= c.scrollLeft + c.clientWidth && s.y + s.height <= c.scrollTop + c.clientHeight;
      }, id);
      const hash = await page.evaluate(() => (window as any).pairdrawSync.hash());
      await rows(page).first().click();
      expect(await page.locator(".dg-act-names").innerText()).toBe("orders.user_id to users.id");
      await page.evaluate(() => (window as any).pairdrawSync.ui.editor.graph.zoomTo(1)); // a new tab opens fitted to the diagram
      expect(await inView("fk")).toBe(false);
      await page.locator(".dg-act-show").click();
      expect(await page.locator(".dg-show-text").innerText()).toMatch(/^Added 1 edge at \d\d:\d\d:\d\d$/);
      expect([await opacity("fk"), await opacity("orders"), await opacity("users.0"), await opacity("a")]).toEqual(["", "0.6", "0.6", "0.25"]);
      expect([await inView("fk"), await inView("users"), await inView("orders")]).toEqual([true, true, true]);
      expect(await page.evaluate(() => (window as any).pairdrawSync.ui.editor.graph.getSelectionCount())).toBe(0);
      await page.screenshot({ path: join(EVIDENCE, shot) });
      return { page, context, opacity, hash };
    };
    const { page, context, opacity, hash } = await shots("light", "show-on-canvas.png");
    const pill = page.locator(".dg-show");
    await page.keyboard.press("Escape");
    expect(await pill.isVisible()).toBe(false);
    expect(await opacity("a")).toBe("");
    expect(await page.locator(".dg-act-show").innerText()).toBe("Show on canvas");

    // nodes: the table added with its rows; a click on the canvas ends it
    await rows(page).nth(1).click();
    await page.locator(".dg-act-show").click();
    expect([await opacity("users"), await opacity("orders.1"), await opacity("fk"), await opacity("a")]).toEqual(["", "", "0.25", "0.25"]);
    const c = (await page.locator(".geDiagramContainer").boundingBox())!;
    await page.mouse.click(c.x + c.width / 2, c.y + c.height - 120);
    expect(await until(() => pill.isVisible(), (v) => !v)).toBe(false);
    expect(await page.evaluate(() => (window as any).pairdrawSync.hash())).toBe(hash);
    await context.close();
    await (await shots("dark", "show-on-canvas-dark.png")).context.close();
    await mcp.close();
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
    expect(await rows(page).first().locator(".dg-act-did").innerText()).toBe(`Note: ${hostile}`);
    await rows(page).first().click();
    expect(await page.locator(".dg-act-client").innerText()).toBe('<b onmouseover="window.__pwned=1">evil</b>');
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
    expect(await rows(page).first().locator(".dg-act-did").innerText()).toBe("Running: addNode 1");
    expect(await page.locator(".dg-act .dg-act-live").evaluate((e) => getComputedStyle(e).animationName)).toBe("dg-pulse");
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await page.locator(".dg-act .dg-act-live").evaluate((e) => getComputedStyle(e).animationName)).toBe("none");
    await mcp.close();
    await context.close();
  });
});
