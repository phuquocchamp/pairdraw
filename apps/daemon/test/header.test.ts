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

describe("header: file name, save state, lint badge", () => {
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

  it("save state: Saving then Saved after an edit, Changed on disk after an external rewrite", async () => {
    const file = join(dir, "states.drawio");
    writeFileSync(file, MESSY);
    const { page, context } = await openTab(browser, live.l!.daemon, file);
    await page.evaluate(() => {
      const w = window as any;
      w.__states = [];
      w.diagentSync.on("status", (s: string) => w.__states.push(s));
      const g = w.diagentSync.ui.editor.graph;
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

  it("lint badge counts equal Engine.lint, the panel lists them and a click selects the cells", async () => {
    const file = join(dir, "lint.drawio");
    writeFileSync(file, MESSY);
    const { page, context } = await openTab(browser, live.l!.daemon, file);
    const issues = await live.l!.engine.lint(file);
    const errors = issues.filter((i) => i.severity === "error").length;
    const warnings = issues.filter((i) => i.severity === "warning").length;
    expect(errors).toBeGreaterThan(0);
    expect(warnings).toBeGreaterThan(0);
    const badge = page.locator(".dg-lint");
    const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
    await hasText(badge, `${plural(errors, "error")}, ${plural(warnings, "warning")}`);
    expect(await badge.getAttribute("data-level")).toBe("error");
    await badge.click();
    const rows = page.locator(".dg-issue");
    expect(await rows.count()).toBe(issues.length);
    await page.screenshot({ path: join(EVIDENCE, "lint-panel.png") });
    const overlap = page.locator('.dg-issue[data-rule="L1.overlap"]');
    await overlap.click();
    const sel: string[] = await page.evaluate(() => (window as any).diagentSync.ui.editor.graph.getSelectionCells().map((c: any) => c.id).sort());
    expect(sel).toEqual(issues.find((i) => i.rule === "L1.overlap")!.ids.slice().sort());
    await page.keyboard.press("Escape");
    expect(await page.locator(".dg-panel").isHidden()).toBe(true);

    // fixing it through the tab updates the badge: no overlap left
    await page.evaluate(() => {
      const g = (window as any).diagentSync.ui.editor.graph;
      const c = g.model.getCell("b");
      const geo = c.geometry.clone();
      geo.x = 700;
      g.model.setGeometry(c, geo);
    });
    const after = await until(() => live.l!.engine.lint(file), (i) => !i.some((x) => x.rule === "L1.overlap"), 4000);
    await hasText(badge, `${plural(after.filter((i) => i.severity === "error").length, "error")}, ${plural(after.filter((i) => i.severity === "warning").length, "warning")}`);
    await context.close();

    // neutral at zero
    const clean = join(dir, "clean.drawio");
    writeFileSync(clean, XML(node("a", "A", 40, 40) + node("b", "B", 300, 40) + `<mxCell id="e" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>`));
    const t2 = await openTab(browser, live.l!.daemon, clean);
    await hasText(t2.page.locator(".dg-lint"), "0 errors, 0 warnings");
    expect(await t2.page.locator(".dg-lint").getAttribute("data-level")).toBe("neutral");
    await t2.context.close();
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
    const hist: { state: string }[] = await page.evaluate(() => (window as any).diagentHeader.pillHistory);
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
