import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const BASE = `http://127.0.0.1:${process.env.PAIRDRAW_WEB_PORT ?? 4803}`;
export const EVIDENCE = fileURLToPath(new URL('../../../evidence/T3-editor/', import.meta.url));
mkdirSync(EVIDENCE, { recursive: true });

export async function launch(): Promise<Browser> {
  return chromium.launch({ channel: 'chrome' });
}

export interface Loaded {
  context: BrowserContext;
  page: Page;
  requests: string[];
}

// Opens the editor in a fresh context and records every request the context makes.
export async function load(browser: Browser, query = ''): Promise<Loaded> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const requests: string[] = [];
  context.on('request', (r) => requests.push(r.url()));
  const page = await context.newPage();
  await page.goto(`${BASE}/${query}`);
  await page.waitForFunction(() => (window as any).pairdrawUi?.editor?.graph != null, null, { timeout: 30_000 });
  await page.waitForTimeout(1500);
  return { context, page, requests };
}

// File menu opens on the second click in some runs, so retry until the popup shows.
export async function openMenu(page: Page, name: string): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await page.click(`text=${name}`);
    await page.waitForTimeout(400);
    if ((await page.locator('.mxPopupMenu').count()) > 0) return;
    await page.keyboard.press('Escape');
  }
  throw new Error(`menu ${name} did not open`);
}

export const menuLabels = (page: Page): Promise<string[][]> =>
  page.evaluate(() =>
    [...document.querySelectorAll('.mxPopupMenu')].map((m) =>
      [...m.querySelectorAll('tr.mxPopupMenuItem')].map((r) => (r.textContent ?? '').trim()),
    ),
  );

export interface Cell { id: string; style: string; shape: string | null; edge: boolean; value: string }

// Graph state for assertions. Cells are described by id, style, computed shape and edge flag.
export const cells = (page: Page): Promise<Cell[]> =>
  page.evaluate(() => {
    const g = (window as any).pairdrawUi.editor.graph;
    return g.model.getChildCells(g.getDefaultParent()).map((c: any) => ({
      id: c.id as string,
      style: (c.style ?? '') as string,
      shape: (g.view.getState(c)?.style.shape ?? null) as string | null,
      edge: g.model.isEdge(c) as boolean,
      value: String(c.value ?? ''),
    }));
  });

export const selection = (page: Page) =>
  page.evaluate(() => {
    const g = (window as any).pairdrawUi.editor.graph;
    return g.getSelectionCells().map((c: any) => ({
      id: c.id as string,
      style: (c.style ?? '') as string,
      shape: (g.view.getState(c)?.style.shape ?? null) as string | null,
      edge: g.model.isEdge(c) as boolean,
    }));
  });

export const tool = (page: Page): Promise<string> =>
  page.evaluate(() => (window as any).pairdrawUi.pairdrawTool);

// Page coordinates of a cell's center.
export const center = (page: Page, id: string) =>
  page.evaluate((cid) => {
    const g = (window as any).pairdrawUi.editor.graph;
    const st = g.view.getState(g.model.getCell(cid));
    const r = g.container.getBoundingClientRect();
    return { x: r.left + st.getCenterX() - g.container.scrollLeft, y: r.top + st.getCenterY() - g.container.scrollTop };
  }, id);

// Back to a known state: lock off, select tool, empty diagram, zoom 100%, canvas focused.
export async function reset(page: Page): Promise<void> {
  await page.evaluate(() => {
    const ui = (window as any).pairdrawUi;
    const g = ui.editor.graph;
    if (g.isEditing()) g.stopEditing(true);
    ui.pairdrawToolLock = false;
    ui.actions.get('pairdrawToolSelect').funct();
    g.removeCells(g.model.getChildCells(g.getDefaultParent()));
    g.clearSelection();
    g.zoomTo(1);
    if (ui.pairdrawZen) ui.actions.get('pairdrawZen').funct();
  });
  await page.waitForTimeout(700);
  await page.mouse.click(700, 400);
}
