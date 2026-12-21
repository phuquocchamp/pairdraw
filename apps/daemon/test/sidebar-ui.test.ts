import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cellsOf, launch, openTab, startLive, tmpDir, until } from "./live-helpers.ts";

const EVIDENCE = fileURLToPath(new URL("../../../evidence/J1-sidebar/", import.meta.url));
mkdirSync(EVIDENCE, { recursive: true });
const dir = realpathSync(tmpDir("side"));
let browser: Browser;
let live: Awaited<ReturnType<typeof startLive>>;
beforeAll(async () => {
  browser = await launch();
  live = await startLive(4837);
});
afterAll(async () => {
  await browser?.close();
  await live?.stop();
});

const DOC = `<mxfile><diagram id="p1" name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="a" value="Alpha" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="60" y="60" width="120" height="60" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>`;
const write = (name: string) => {
  const f = join(dir, name);
  writeFileSync(f, DOC);
  return f;
};
const rect = (page: Page, sel: string) => page.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; });
const names = (page: Page) => page.locator(".dg-fly-name").evaluateAll((els) => els.map((e) => e.textContent));
const groups = (page: Page) => page.locator(".dg-fly-group").evaluateAll((els) => els.map((e) => e.textContent));
const flyOpen = (page: Page) => page.locator(".dg-fly").isVisible();

describe("workspace rail", () => {
  it("sits left of the whole editor, which is 48px narrower, and takes drawio's header logo", async () => {
    const f = write("layout.drawio");
    const { page, context } = await openTab(browser, live.daemon, f);
    const rail = await rect(page, ".dg-rail");
    expect(rail).toEqual({ x: 0, y: 0, w: 48, h: 900 });
    expect(await page.locator(".dg-rail .dg-rail-btn").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")))).toEqual(["Diagrams", "New diagram"]);
    expect(await page.locator(".dg-rail-logo").getAttribute("href")).toBe("/about.html");
    expect(await page.locator(".geAppIcon").isVisible()).toBe(false);
    expect((await rect(page, ".geMenubarContainer")).x).toBe(48);
    expect((await rect(page, ".geToolbarContainer")).h).toBe(0); // the tool group floats on the canvas
    expect((await rect(page, ".geEditor > .geSidebarContainer:not(.geFormatContainer)")).x).toBe(48);
    const fmt = await rect(page, ".geEditor > .geFormatContainer");
    expect(fmt.x + fmt.w).toBe(1440);
    // drawio's menus still open under their label
    const file = page.locator(".geMenubar .geItem", { hasText: "File" }).first();
    const label = await file.boundingBox();
    await file.click();
    const menu = await rect(page, ".mxPopupMenu");
    expect(Math.abs(menu.x - label!.x)).toBeLessThan(12);
    expect(menu.y).toBeGreaterThanOrEqual(label!.y + label!.height - 2);
    await page.keyboard.press("Escape");
    await page.screenshot({ path: join(EVIDENCE, "rail.png") });
    await context.close();
  });

  it("opens the Diagrams flyout over the canvas, lists open and recent diagrams, and opens one here or in a new tab", async () => {
    const a = write("alpha.drawio"), b = write("beta.drawio"), c = write("gamma.drawio");
    const tc = await openTab(browser, live.daemon, c); // gamma gets a history, then its tab closes
    await tc.context.close();
    const tb = await openTab(browser, live.daemon, b);
    const { page, context } = await openTab(browser, live.daemon, a);
    const canvas = await rect(page, ".geDiagramContainer");
    await page.locator('.dg-rail-btn[aria-label="Diagrams"]').click();
    expect(await flyOpen(page)).toBe(true);
    expect(await rect(page, ".geDiagramContainer")).toEqual(canvas); // over the canvas, not beside it
    await until(() => groups(page), (g) => g[0] === "Open in tabs (2)");
    const n = await until(() => names(page), (x) => x.includes("gamma.drawio"));
    expect(n.slice(0, 2)).toEqual(["alpha.drawio", "beta.drawio"]);
    expect(await page.locator('.dg-fly-row[aria-current="page"] .dg-fly-name').textContent()).toBe("alpha.drawio");
    expect(await page.locator(".dg-fly-item", { hasText: "alpha.drawio" }).locator(".dg-fly-ext").count()).toBe(0);
    expect(await page.locator(".dg-fly-item", { hasText: "beta.drawio" }).locator(".dg-fly-sub").textContent()).toBe("Open in another tab");
    await page.screenshot({ path: join(EVIDENCE, "flyout.png") });

    // typing in the filter is not a drawio shortcut, even with a cell selected
    await page.evaluate(() => { const g = (window as any).pairdrawSync.ui.editor.graph; g.setSelectionCell(g.model.getCell("a")); });
    const before = await cellsOf(page);
    await page.locator(".dg-fly input").click();
    await page.locator(".dg-fly input").pressSequentially("gam");
    expect(await names(page)).toEqual(["gamma.drawio"]);
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Delete");
    expect(await cellsOf(page)).toEqual(before);
    await page.locator(".dg-fly input").fill("");

    // Escape and a click outside close it
    await page.keyboard.press("Escape");
    expect(await flyOpen(page)).toBe(false);
    await page.locator('.dg-rail-btn[aria-label="Diagrams"]').click();
    await page.mouse.click(1000, 500);
    expect(await flyOpen(page)).toBe(false);

    // the arrow opens a new tab, a click opens here
    await page.locator('.dg-rail-btn[aria-label="Diagrams"]').click();
    const [popup] = await Promise.all([context.waitForEvent("page"), page.locator(".dg-fly-item", { hasText: "gamma.drawio" }).locator(".dg-fly-ext").click()]);
    await popup.waitForFunction(() => (window as any).pairdrawSync?.stats?.fulls >= 1, null, { timeout: 60_000 });
    expect(await popup.evaluate(() => (window as any).pairdrawSync.file)).toBe(c);
    await popup.close();
    await tb.context.close();
    await until(() => groups(page), (g) => g[0] === "Open in tabs (1)");
    await page.locator(".dg-fly-item", { hasText: "beta.drawio" }).locator(".dg-fly-row").click();
    await page.waitForURL((u) => u.searchParams.get("file") === b);
    await page.waitForFunction(() => (window as any).pairdrawSync?.stats?.fulls >= 1);
    expect(await page.evaluate(() => (window as any).pairdrawSync.file)).toBe(b);
    await context.close();
  });

  it("New creates an uncompressed diagram from a template in the open diagram's folder, never over a file", async () => {
    const f = write("start.drawio");
    const { page, context } = await openTab(browser, live.daemon, f);
    await page.locator('.dg-rail-btn[aria-label="New diagram"]').click();
    await until(() => page.locator(".dg-tpl").count(), (k) => k === 8);
    expect(await page.locator(".dg-new label", { hasText: "Folder" }).locator("input").inputValue()).toBe(dir);
    await page.locator('.dg-tpl[data-template="flowchart"]').click();
    const name = page.locator(".dg-new label", { hasText: "File name" }).locator("input");
    expect(await name.inputValue()).toBe("flowchart.drawio");
    await page.screenshot({ path: join(EVIDENCE, "new.png") });
    await page.locator(".dg-new .dg-btn-primary").click();
    const made = join(dir, "flowchart.drawio");
    await page.waitForURL((u) => u.searchParams.get("file") === made);
    await page.waitForFunction(() => (window as any).pairdrawSync?.stats?.fulls >= 1);
    const xml = readFileSync(made, "utf8");
    expect(xml).toMatch(/<diagram[^>]*><mxGraphModel/);
    expect((await cellsOf(page)).length).toBeGreaterThan(3);

    // the same name again fails, and a path in the name is refused
    await page.locator('.dg-rail-btn[aria-label="New diagram"]').click();
    await page.locator('.dg-tpl[data-template="flowchart"]').click();
    await name.fill("flowchart.drawio");
    await page.locator(".dg-new .dg-btn-primary").click();
    await until(() => page.locator(".dg-new-error").textContent(), (t) => !!t);
    expect(await page.locator(".dg-new-error").textContent()).toMatch(/already exists/);
    await name.fill("../escape.drawio");
    await page.locator(".dg-new .dg-btn-primary").click();
    await until(() => page.locator(".dg-new-error").textContent(), (t) => /file name/.test(t ?? ""));
    expect(existsSync(join(dir, "..", "escape.drawio"))).toBe(false);
    await page.keyboard.press("Escape");
    expect(await page.locator(".dg-new-scrim").isVisible()).toBe(false);
    await context.close();
  });
});
