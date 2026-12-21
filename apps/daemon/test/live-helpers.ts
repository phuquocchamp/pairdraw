import { mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { startDaemon, type Daemon } from "../src/daemon.ts";
import { createEngine } from "../src/engine.ts";
import type { EngineApi } from "../src/engine-api.ts";

export const EVIDENCE = fileURLToPath(new URL("../../../evidence/F3-live/", import.meta.url));
mkdirSync(EVIDENCE, { recursive: true });

export const SCRATCH = "/private/tmp/claude-1574288596/s/612464129103/scratchpad/f3";
mkdirSync(SCRATCH, { recursive: true });

export const tmpDir = (prefix: string) => mkdtempSync(join(SCRATCH, prefix));

export type LiveEngine = EngineApi & { close(): Promise<void> };

export async function startLive(port: number, opts: { engine?: LiveEngine; agentTtlMs?: number; wrap?: (e: LiveEngine) => LiveEngine } = {}) {
  let engine = opts.engine ?? (await createEngine({ port: 0 }));
  if (opts.wrap) engine = opts.wrap(engine);
  const home = mkdtempSync(join(SCRATCH, "h"));
  const daemon = await startDaemon({ engine, home, httpPort: port, agentTtlMs: opts.agentTtlMs });
  if (!daemon) throw new Error("daemon did not start");
  return { engine, daemon, home, stop: async () => { await daemon.close(); await engine.close(); } };
}

export const launch = (): Promise<Browser> => chromium.launch({ channel: "chrome" });

export interface Tab { context: BrowserContext; page: Page }

// Opens the editor through the one-time URL, like a user would, and waits for the first full sync.
export async function openTab(browser: Browser, daemon: Daemon, file: string, scheme: "light" | "dark" = "light"): Promise<Tab> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
  const page = await context.newPage();
  await page.goto(daemon.openUrl(file));
  if (scheme === "dark") await page.goto(`${page.url()}&dark=1`); // drawio's own switch; the cookie is already set
  await page.waitForFunction(() => (window as any).pairdrawSync?.stats?.fulls >= 1, null, { timeout: 60_000 });
  return { context, page };
}

export const cellsOf = (page: Page) =>
  page.evaluate(() => {
    const m = (window as any).pairdrawSync.ui.editor.graph.model;
    return Object.values(m.cells as Record<string, any>)
      .filter((c: any) => c.id !== "0" && c.id !== "1")
      .map((c: any) => ({ id: c.id, value: typeof c.value === "string" ? c.value : (c.value?.getAttribute?.("label") ?? ""), x: c.geometry?.x ?? null, y: c.geometry?.y ?? null }))
      .sort((a: any, b: any) => (a.id < b.id ? -1 : 1));
  });

export const tabHash = (page: Page): Promise<string> => page.evaluate(() => (window as any).pairdrawSync.hash());

// Page coordinates of a cell's center.
export const center = (page: Page, id: string) =>
  page.evaluate((cid) => {
    const g = (window as any).pairdrawSync.ui.editor.graph;
    const st = g.view.getState(g.model.getCell(cid));
    const r = g.container.getBoundingClientRect();
    return { x: r.left + st.getCenterX() - g.container.scrollLeft, y: r.top + st.getCenterY() - g.container.scrollTop };
  }, id);

export async function until<T>(fn: () => Promise<T> | T, ok: (v: T) => boolean, ms = 5000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (ok(v) || Date.now() > end) return v;
    await new Promise((r) => setTimeout(r, 25));
  }
}
