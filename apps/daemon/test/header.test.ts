import { realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Browser, Locator, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMcpServer, DaemonClient } from "../../../packages/mcp/src/index.ts";
import { EVIDENCE, launch, openTab, startLive, tmpDir, until, type LiveEngine } from "./live-helpers.ts";

const dir = realpathSync(tmpDir("hdr"));
let browser: Browser;
beforeAll(async () => { browser = await launch(); });
afterAll(async () => { await browser?.close(); });

const XML = (cells: string) =>
  `<mxfile><diagram id="p1" name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel></diagram></mxfile>`;
const node = (id: string, label: string, x: number, y: number, extra = "") =>
  `<mxCell id="${id}" value="${label}" style="rounded=1;whiteSpace=wrap;html=1;${extra}" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="120" height="60" as="geometry"/></mxCell>`;
// a and b overlap (L1.overlap error), c has a font below 9 (warning)
const MESSY = XML(node("a", "Alpha", 60, 60) + node("b", "Beta", 100, 80) + node("c", "Gamma", 400, 60, "fontSize=6;") + node("d", "Delta", 400, 200));

// Playwright's expect is not available (playwright-core only): poll the text instead.
const hasText = async (loc: Locator, want: string) => {
  const got = await until(() => loc.first().innerText(), (t) => t === want, 4000);
  expect(got).toBe(want);
};
const txt = (page: Page, sel: string) => page.locator(sel).first().innerText();
const saveText = (page: Page) => txt(page, ".dg-save");

async function mcpFor(home: string) {
  const server = createMcpServer(new DaemonClient({ home }), "hdr-session");
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  const c = new Client({ name: "t", version: "0" });
  await c.connect(a);
  return c;
}

describe("header: file name, save state, notes badge", () => {
  const live: { l?: Awaited<ReturnType<typeof startLive>> } = {};
  beforeAll(async () => {
    live.l = await startLive(4825, {
      // slow saves so the Saving state is observable
      wrap: (e): LiveEngine => ({ ...e, sync: { ...e.sync!, save: async (f) => { await new Promise((r) => setTimeout(r, 600)); return e.sync!.save(f); } } }),
    });
  });
  afterAll(async () => { await live.l?.stop(); });

  it("shows the real file name, the full path on hover, and Saved when idle", async () => {
    const file = join(dir, "My Diagram.drawio");
    writeFileSync(file, MESSY);
    const { page, context } = await openTab(browser, live.l!.daemon, file);
    const name = page.locator(".geFilename");
    await hasText(name, "My Diagram.drawio");
    expect(await name.getAttribute("title")).toBe(file);
    expect(await saveText(page)).toBe("Saved");
    expect(await page.title()).toContain("My Diagram.drawio");
    // no drawio "Unsaved changes" chrome next to our state
    expect(await page.locator(".geStatus").first().isVisible()).toBe(false);
    await page.screenshot({ path: join(EVIDENCE, "header-light.png") });
    await context.close();
    const dark = await openTab(browser, live.l!.daemon, file, "dark");
    await dark.page.waitForTimeout(800);
    await dark.page.screenshot({ path: join(EVIDENCE, "header-dark.png") });
    await dark.context.close();
  });

  it("puts the save state, the agent pill and the notes badge in the menubar row, and the header stays collapsed with no chevron", async () => {
    const file = join(dir, "collapse.drawio");
    writeFileSync(file, MESSY);
    const { page, context } = await openTab(browser, live.l!.daemon, file);
    const right = page.locator(".dg-right");
    expect(await right.evaluate((e) => e.parentElement!.classList.contains("geToolbarEnd"))).toBe(true);
    expect(await right.evaluate((e) => e.parentElement!.parentElement!.classList.contains("geMenubarContainer"))).toBe(true);
    expect(await right.evaluate((e) => e.nextElementSibling?.classList.contains("geButton"))).toBe(true); // before format
    expect(await page.locator(".dg-pill").evaluate((e) => getComputedStyle(e).borderRadius)).toBe("4px");
    expect(await page.locator(".dg-notes").evaluate((e) => getComputedStyle(e).borderRadius)).toBe("4px");

    // only format remains in the end group (fullscreen is in the View menu)
    expect(await page.locator(".geToolbarEnd > a.geButton").count()).toBe(1);
    // none of drawio's main buttons stay: undo and redo lead the tool group, the panels and menus hold the rest
    expect(await page.locator(".geToolbarContainer .geToolbar:not(.geToolbarEnd) > *").count()).toBe(0);
    expect(await page.evaluate(() => [...document.querySelectorAll(".dg-tools > a.geButton")].map((e: any) => e.omniboxAction)))
      .toEqual(["undo", "redo"]);
    // the save state and the tool group share no row
    const [save, tools] = [await page.locator(".dg-save").boundingBox(), await page.locator(".dg-tools").boundingBox()];
    expect(save!.y + save!.height).toBeLessThanOrEqual(tools!.y);
    expect(await page.locator(".dg-save").evaluate((e) => e.parentElement!.classList.contains("dg-right"))).toBe(true);
    // collapsed on open, and drawio's own expand (stored setting, leaving fullscreen) is overridden
    await until(() => page.evaluate(() => (window as any).pairdrawSync.ui.compactMode), (c) => c === true);
    await page.evaluate(() => (window as any).pairdrawSync.ui.setCompactMode(false));
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => (window as any).pairdrawSync.ui.compactMode)).toBe(true);
    expect(await page.locator(".geFilename").isVisible()).toBe(false);
    expect(await page.locator(".dg-save").isVisible()).toBe(true);

    await page.locator(".dg-notes").click();
    const badge = (await page.locator(".dg-notes").boundingBox())!;
    const panel = (await page.locator(".dg-panel").boundingBox())!;
    expect(panel.y).toBeGreaterThan(badge.y + badge.height);
    expect(panel.y).toBeLessThan(badge.y + badge.height + 20);
    await page.keyboard.press("Escape");
    await page.screenshot({ path: join(EVIDENCE, "header-no-collapse.png") });
    await context.close();
  });

  it("tool group: floats on the canvas, top center, the toolbar row is gone, and its tools draw", async () => {
    const file = join(dir, "tools.drawio");
    writeFileSync(file, MESSY);
    const { page, context } = await openTab(browser, live.l!.daemon, file);
    const layout = () => page.evaluate(() => {
      const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      return {
        floating: document.querySelector(".dg-tools-wrap")!.parentElement!.classList.contains("geEditor"),
        group: r(".dg-tools"), canvas: r(".geDiagramContainer"), row: r(".geToolbarContainer"),
        end: r(".geToolbarEnd"), bar: r(".geMenubarContainer"),
      };
    });
    for (const width of [1920, 1440, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(300);
      const b = await layout();
      expect(b.floating).toBe(true);
      expect(b.row.height).toBe(0); // no toolbar row
      expect(b.canvas.top).toBeLessThanOrEqual(b.bar.bottom + 11); // the canvas starts under the menubar and its 10px gutter
      expect(b.group.top - b.canvas.top).toBeGreaterThanOrEqual(8); // on the canvas, near its top
      expect(b.group.top - b.canvas.top).toBeLessThan(20);
      expect(Math.abs((b.group.left + b.group.right) / 2 - (b.canvas.left + b.canvas.right) / 2)).toBeLessThan(4); // centered
      expect(b.end.right).toBeLessThanOrEqual(b.bar.right + 0.5); // format stays on screen, in the menubar row
      expect(b.bar.right - b.end.right).toBeLessThan(12);
      await page.screenshot({ path: join(EVIDENCE, `tool-group-${width}.png`), clip: { x: 0, y: 0, width, height: 120 } });
    }
    // a click on the floating Rectangle button, then a drag on the canvas, draws a rectangle there
    const before = await page.evaluate(() => { const g = (window as any).pairdrawSync.ui.editor.graph; return g.model.getChildCells(g.getDefaultParent()).length; });
    await page.locator('.dg-tool[aria-label^="Rectangle"]').click();
    const c = await page.locator(".geDiagramContainer").boundingBox();
    const x = c!.x + c!.width / 2, y = c!.y + c!.height / 2 + 120;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 160, y + 80, { steps: 6 });
    await page.mouse.up();
    const after = await page.evaluate(() => { const g = (window as any).pairdrawSync.ui.editor.graph; return g.model.getChildCells(g.getDefaultParent()).length; });
    expect(after).toBe(before + 1);
    await context.close();
  });

  it("save state: Saving then Saved after an edit, Changed on disk after an external rewrite", async () => {
    const file = join(dir, "states.drawio");
    writeFileSync(file, MESSY);
    const { page, context } = await openTab(browser, live.l!.daemon, file);
    await page.evaluate(() => {
      const w = window as any;
      w.__states = [];
      w.pairdrawSync.on("status", (s: string) => w.__states.push(s));
      const g = w.pairdrawSync.ui.editor.graph;
      g.model.setValue(g.model.getCell("c"), "Renamed");
    });
    await until(() => saveText(page), (t) => t === "Saved", 4000);
    const states: string[] = await page.evaluate(() => (window as any).__states);
    expect(states).toEqual(["saving", "saved"]);
    expect(await saveText(page)).toBe("Saved");

    writeFileSync(file, XML(node("z", "Fresh", 40, 40)));
    await until(() => saveText(page), (t) => t === "Changed on disk", 3000);
    expect(await saveText(page)).toBe("Changed on disk");
    await until(() => saveText(page), (t) => t === "Saved", 6000); // the reload succeeded, so it settles
    // unparseable content (half written file): engine keeps its state and the badge stays
    writeFileSync(file, "<mxfile><diagram");
    await until(() => saveText(page), (t) => t === "Changed on disk", 3000);
    await page.waitForTimeout(3500);
    expect(await saveText(page)).toBe("Changed on disk");
    await context.close();
  });

  it("notes badge counts agent notes, the panel lists them newest first as plain text, a click selects the cells", async () => {
    const l = live.l!;
    const mcp = await mcpFor(l.home);
    const file = join(dir, "notes.drawio");
    writeFileSync(file, MESSY);
    const { page, context } = await openTab(browser, l.daemon, file);
    const badge = page.locator(".dg-notes");
    await hasText(badge, "0 notes");
    expect(await badge.getAttribute("data-count")).toBe("0");
    const dot = () => page.locator(".dg-notes .dg-dot").evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(await dot()).not.toBe("rgb(43, 212, 143)");

    const hostile = '<img src=x onerror="window.__pwned=1"> overlap of Alpha and Beta';
    await mcp.callTool({ name: "add_note", arguments: { file, text: "First note" } });
    await hasText(badge, "1 note");
    const t0 = Date.now();
    await mcp.callTool({ name: "add_note", arguments: { file, text: hostile, ids: ["a", "b"], level: "warning" } });
    await hasText(badge, "2 notes");
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(await dot()).toBe("rgb(43, 212, 143)");

    // a tab opened later gets the notes with its first sync
    const t2 = await openTab(browser, l.daemon, file);
    await hasText(t2.page.locator(".dg-notes"), "2 notes");
    await t2.context.close();

    await badge.click();
    const rows = page.locator(".dg-note");
    expect(await rows.count()).toBe(2);
    expect(await rows.nth(0).locator(".dg-note-text").innerText()).toBe(hostile); // newest first, as text
    expect(await rows.nth(1).locator(".dg-note-text").innerText()).toBe("First note");
    expect(await rows.nth(0).locator(".dg-note-time").innerText()).toMatch(/^\d\d:\d\d$/);
    expect(await page.locator(".dg-panel img").count()).toBe(0);
    expect(await page.evaluate(() => (window as any).__pwned)).toBeUndefined();
    await page.screenshot({ path: join(EVIDENCE, "notes-panel.png") });
    await rows.nth(0).click();
    const sel: string[] = await page.evaluate(() => (window as any).pairdrawSync.ui.editor.graph.getSelectionCells().map((c: any) => c.id).sort());
    expect(sel).toEqual(["a", "b"]);
    await page.keyboard.press("Escape");
    expect(await page.locator(".dg-panel").isHidden()).toBe(true);
    // Cmd/Ctrl+Shift+L toggles the same panel
    await page.keyboard.press("ControlOrMeta+Shift+L");
    expect(await page.locator(".dg-panel").isVisible()).toBe(true);
    await page.keyboard.press("ControlOrMeta+Shift+L");
    expect(await page.locator(".dg-panel").isHidden()).toBe(true);

    await mcp.callTool({ name: "clear_notes", arguments: { file } });
    await hasText(badge, "0 notes");
    // only the last 50 are kept
    for (let i = 0; i < 52; i++) await mcp.callTool({ name: "add_note", arguments: { file, text: `n${i}` } });
    await hasText(badge, "50 notes");
    await badge.click();
    expect(await page.locator(".dg-note").first().locator(".dg-note-text").innerText()).toBe("n51");
    await mcp.close();
    await context.close();
  });
});

describe("header: offline", () => {
  it("shows Offline when the daemon goes away", async () => {
    const l = await startLive(4826);
    const file = join(dir, "off.drawio");
    writeFileSync(file, MESSY);
    const { page, context } = await openTab(browser, l.daemon, file);
    expect(await saveText(page)).toBe("Saved");
    await l.stop();
    await until(() => saveText(page), (t) => t === "Offline", 4000);
    expect(await saveText(page)).toBe("Offline");
    await context.close();
  });
});

describe("header: agent pill", () => {
  it("offline grey, connected green and pulsing while a patch applies, offline again after the window", async () => {
    const l = await startLive(4827, {
      agentTtlMs: 3000,
      wrap: (e): LiveEngine => ({ ...e, applyPatch: async (p, h) => { await new Promise((r) => setTimeout(r, 500)); return e.applyPatch(p, h); } }),
    });
    const mcp = await mcpFor(l.home);
    const file = join(dir, "pill.drawio");
    writeFileSync(file, XML(node("a", "A", 40, 40)));
    const { page, context } = await openTab(browser, l.daemon, file);
    const pill = page.locator(".dg-pill");
    const dotColor = () => page.locator(".dg-pill .dg-dot").evaluate((e) => getComputedStyle(e).backgroundColor);
    await hasText(pill, "Agent offline");
    expect(await dotColor()).not.toBe("rgb(43, 212, 143)");
    await context.newPage(); // keep the context alive while we patch

    const done = mcp.callTool({ name: "patch_diagram", arguments: { file, ops: [{ op: "addNode", id: "n", label: "New" }] } });
    await until(() => page.locator(".dg-pill").getAttribute("data-state"), (s) => s === "pulsing", 3000);
    expect(await pill.getAttribute("data-state")).toBe("pulsing");
    expect(await pill.innerText()).toBe("Agent connected");
    expect(await dotColor()).toBe("rgb(43, 212, 143)");
    await page.screenshot({ path: join(EVIDENCE, "live-agent-patch.png") });
    await done;
    await until(() => pill.getAttribute("data-state"), (s) => s === "online", 3000);
    expect(await pill.getAttribute("data-state")).toBe("online");
    const hist: { state: string }[] = await page.evaluate(() => (window as any).pairdrawHeader.pillHistory);
    expect(hist.map((h) => h.state)).toEqual(["offline", "online", "pulsing", "online"]);

    await until(() => pill.getAttribute("data-state"), (s) => s === "offline", 6000); // ttl 3 s
    await hasText(pill, "Agent offline");

    // prefers-reduced-motion: no animation while pulsing
    await page.emulateMedia({ reducedMotion: "reduce" });
    const done2 = mcp.callTool({ name: "patch_diagram", arguments: { file, ops: [{ op: "addNode", id: "m", label: "More" }] } });
    await until(() => pill.getAttribute("data-state"), (s) => s === "pulsing", 3000);
    expect(await page.locator(".dg-pill .dg-dot").evaluate((e) => getComputedStyle(e).animationName)).toBe("none");
    await done2;
    await mcp.close();
    await context.close();
    await l.stop();
  });
});
