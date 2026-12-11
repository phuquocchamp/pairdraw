import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, PORT, type Relay } from './server.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const EVIDENCE = join(here, '../../evidence/T2-sync');
const GLUE = join(here, 'glue.js');
// offline=1 turns off cloud clients, plugins and the service worker; local=1 and
// an empty file mean no storage dialog.
const BASE = `http://127.0.0.1:${PORT}/?offline=1&local=1&splash=0&lang=en`;

type Cell = { id: string; value: string; vertex: boolean; edge: boolean; source: string | null; target: string | null; x: number | null; y: number | null };

let browser: Browser;
let server: Awaited<ReturnType<typeof startServer>>;
let relay: Relay;
let engine: Page;
let tab: Page;
const results: Record<string, unknown> = {};

const cells = (p: Page) => p.evaluate(() => (window as any).__sync.cells() as Cell[]);
const hash = (p: Page) => p.evaluate(() => (window as any).__sync.hash() as string);
const stats = (p: Page) => p.evaluate(() => (window as any).__sync.stats as { sent: number; applied: number; errors: string[] });
const undoState = (p: Page) => p.evaluate(() => (window as any).__sync.undo() as { size: number; next: number });

async function waitUntil(fn: () => Promise<boolean>, what: string, ms = 5000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('timeout waiting for ' + what);
}

const converged = async () => (await hash(engine)) === (await hash(tab));
const waitConverged = () => waitUntil(converged, 'engine and tab hashes to match');

async function open(role: string): Promise<Page> {
  const p = await browser.newPage({ viewport: { width: 900, height: 640 } });
  p.on('pageerror', (e) => { throw e; });
  await p.addInitScript({ path: GLUE });
  await p.goto(`${BASE}&role=${role}`);
  await p.waitForFunction(() => (window as any).__sync?.ready, null, { timeout: 15000 });
  return p;
}

async function freshPair() {
  await engine?.close(); await tab?.close();
  engine = await open('engine');
  tab = await open('tab');
  await waitConverged();
}

/** What a bridge applyOps would do: several cells in a single model update. */
const engineAddAgentCells = (p: Page) => p.evaluate(() => {
  const g = (window as any).__sync.ui.editor.graph;
  g.model.beginUpdate();
  try {
    const parent = g.getDefaultParent();
    const a = g.insertVertex(parent, 'a', 'Client', 40, 40, 120, 60);
    const b = g.insertVertex(parent, 'b', 'API', 240, 40, 120, 60);
    const c = g.insertVertex(parent, 'c', 'DB', 440, 40, 120, 60);
    g.insertEdge(parent, 'e1', 'calls', a, b);
  } finally { g.model.endUpdate(); }
});

const shot = async (p: Page, name: string) => { await p.screenshot({ path: join(EVIDENCE, name) }); };

/** Screenshots both pages and composes them side by side in one image. */
async function composed(name: string, title: string) {
  const [e, t] = await Promise.all([engine.screenshot(), tab.screenshot()]);
  const page = await browser.newPage({ viewport: { width: 1820, height: 720 } });
  await page.setContent(`<body style="margin:0;font:14px sans-serif;background:#222;color:#fff">
    <div style="padding:6px 12px">${title}</div>
    <div style="display:flex;gap:10px;padding:0 10px">
      <figure style="margin:0"><figcaption>engine page</figcaption><img src="data:image/png;base64,${e.toString('base64')}" width="900"></figure>
      <figure style="margin:0"><figcaption>tab page (user edits here)</figcaption><img src="data:image/png;base64,${t.toString('base64')}" width="900"></figure>
    </div></body>`);
  await page.screenshot({ path: join(EVIDENCE, name) });
  await page.close();
}

const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const p95 = (a: number[]) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * 0.95))];

beforeAll(async () => {
  mkdirSync(EVIDENCE, { recursive: true });
  server = await startServer();
  relay = server.relay;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
});

afterAll(async () => {
  writeFileSync(join(EVIDENCE, 'results.json'), JSON.stringify(results, null, 2));
  await browser?.close();
  await relay?.close();
});

beforeEach(async () => { relay.hold(false); await freshPair(); });

describe('drawio diffPages/patchPages sync between engine and tab', () => {
  it('(a) engine adds 3 nodes + edge in one update, tab shows them', async () => {
    await composed('01-engine-and-tab-before.png', 'before: both pages empty');
    await engineAddAgentCells(engine);
    await waitConverged();
    const c = await cells(tab);
    expect(c.map((x) => x.id)).toEqual(['a', 'b', 'c', 'e1']);
    expect(c.find((x) => x.id === 'e1')).toMatchObject({ edge: true, source: 'a', target: 'b', value: 'calls' });
    expect(c.find((x) => x.id === 'b')).toMatchObject({ value: 'API', x: 240, y: 40 });
    expect((await stats(tab)).errors).toEqual([]);
    // no echo: tab applied one patch and sent nothing back
    expect(await stats(tab)).toMatchObject({ applied: 1, sent: 0 });
    expect(await stats(engine)).toMatchObject({ applied: 0, sent: 1 });
    await composed('02-after-engine-patch-tab.png', 'after engine adds Client, API, DB and an edge in one model update');
    results.a = { ok: true };
  });

  it('(b) user moves and relabels a node in the tab, engine sees it', async () => {
    await engineAddAgentCells(engine);
    await waitConverged();
    // real mouse drag of node "a" in the tab
    const pos = await tab.evaluate(() => {
      const g = (window as any).__sync.ui.editor.graph;
      const s = g.view.getState(g.model.getCell('a'));
      const r = g.container.getBoundingClientRect();
      return { x: r.left + s.getCenterX() - g.container.scrollLeft, y: r.top + s.getCenterY() - g.container.scrollTop };
    });
    await tab.mouse.move(pos.x, pos.y);
    await tab.mouse.down();
    await tab.mouse.move(pos.x + 60, pos.y + 40, { steps: 8 });
    await tab.mouse.move(pos.x + 120, pos.y + 80, { steps: 8 });
    await tab.mouse.up();
    // relabel with the keyboard: node is selected after the drag
    await tab.keyboard.press('F2');
    await tab.waitForFunction(() => (window as any).__sync.ui.editor.graph.isEditing(), null, { timeout: 3000 });
    await tab.waitForTimeout(200); // the cell editor takes focus asynchronously
    await tab.keyboard.press('ControlOrMeta+a');
    await tab.keyboard.type('Browser');
    await tab.evaluate(() => (window as any).__sync.ui.editor.graph.stopEditing(false));
    await waitConverged();
    const a = (await cells(engine)).find((x) => x.id === 'a')!;
    expect(a.value).toBe('Browser');
    expect(a.x).toBeGreaterThan(100);
    expect(a.y).toBeGreaterThan(80);
    expect((await stats(engine)).errors).toEqual([]);
    await composed('03-after-tab-edit-engine.png', 'after user drags Client and renames it Browser in the tab');
    results.b = { ok: true, finalA: a };
  });

  it('(c) concurrent edits to different cells both survive', async () => {
    await engineAddAgentCells(engine);
    await waitConverged();
    relay.hold(true); // both sides edit before either sees the other
    await engine.evaluate(() => { const g = (window as any).__sync.ui.editor.graph; g.model.setValue(g.model.getCell('b'), 'API v2'); });
    await tab.evaluate(() => {
      const g = (window as any).__sync.ui.editor.graph;
      const c = g.model.getCell('c'); const geo = c.getGeometry().clone(); geo.x = 500; geo.y = 200; g.model.setGeometry(c, geo);
    });
    relay.hold(false);
    await waitConverged();
    for (const p of [engine, tab]) {
      const c = await cells(p);
      expect(c.find((x) => x.id === 'b')!.value).toBe('API v2');
      expect(c.find((x) => x.id === 'c')).toMatchObject({ x: 500, y: 200 });
    }
    results.c = { ok: true };
  });

  it('(d) concurrent edits to the same cell: documents what happens', async () => {
    await engineAddAgentCells(engine);
    await waitConverged();
    // d1: same cell, same property (label)
    relay.hold(true);
    await engine.evaluate(() => { const g = (window as any).__sync.ui.editor.graph; g.model.setValue(g.model.getCell('b'), 'FROM-ENGINE'); });
    await tab.evaluate(() => { const g = (window as any).__sync.ui.editor.graph; g.model.setValue(g.model.getCell('b'), 'FROM-TAB'); });
    relay.hold(false);
    await new Promise((r) => setTimeout(r, 800));
    const d1 = {
      engine: (await cells(engine)).find((x) => x.id === 'b')!.value,
      tab: (await cells(tab)).find((x) => x.id === 'b')!.value,
      converged: await converged(),
    };
    // d2: same cell, different properties (label vs geometry)
    await freshPair();
    await engineAddAgentCells(engine);
    await waitConverged();
    relay.hold(true);
    await engine.evaluate(() => { const g = (window as any).__sync.ui.editor.graph; g.model.setValue(g.model.getCell('b'), 'LABEL-E'); });
    await tab.evaluate(() => {
      const g = (window as any).__sync.ui.editor.graph;
      const c = g.model.getCell('b'); const geo = c.getGeometry().clone(); geo.x = 333; g.model.setGeometry(c, geo);
    });
    relay.hold(false);
    await new Promise((r) => setTimeout(r, 800));
    const d2 = {
      engine: (await cells(engine)).find((x) => x.id === 'b')!,
      tab: (await cells(tab)).find((x) => x.id === 'b')!,
      converged: await converged(),
    };
    results.d = { d1_sameProperty: d1, d2_differentProperties: d2 };
    console.log('(d) result', JSON.stringify(results.d));
    expect((await stats(engine)).errors).toEqual([]);
    expect((await stats(tab)).errors).toEqual([]);
    // d2 must keep both edits on both sides
    expect(d2.engine).toMatchObject({ value: 'LABEL-E', x: 333 });
    expect(d2.tab).toMatchObject({ value: 'LABEL-E', x: 333 });
  });

  it('(e) one Ctrl/Cmd+Z in the tab reverts the whole engine patch (and nothing else)', async () => {
    // a local tab edit first, so the undo stack has an older entry that must survive
    await tab.evaluate(() => {
      const g = (window as any).__sync.ui.editor.graph;
      g.model.beginUpdate();
      try { g.insertVertex(g.getDefaultParent(), 'mine', 'user node', 600, 300, 100, 40); } finally { g.model.endUpdate(); }
    });
    await waitConverged();
    const before = await undoState(tab);
    await engineAddAgentCells(engine);
    await waitConverged();
    const afterPatch = await undoState(tab);
    expect(afterPatch.size - before.size).toBe(1); // the whole patch is exactly one undo edit
    expect((await cells(tab)).map((x) => x.id)).toEqual(['a', 'b', 'c', 'e1', 'mine']);

    // real keyboard shortcut in the tab
    await tab.mouse.click(700, 500); // focus the canvas, empty area
    await tab.keyboard.press('ControlOrMeta+z');
    await waitConverged();
    const afterUndo = await undoState(tab);
    const tabIds = (await cells(tab)).map((x) => x.id);
    const engineIds = (await cells(engine)).map((x) => x.id);
    expect(tabIds).toEqual(['mine']); // all four patch cells gone in one step, user node kept
    expect(engineIds).toEqual(['mine']); // and the undo propagated to the engine
    await composed('04-after-undo.png', 'after one Ctrl/Cmd+Z in the tab: whole engine patch reverted, user node kept, engine follows');

    // redo brings the patch back
    await tab.keyboard.press('ControlOrMeta+Shift+z');
    await waitConverged();
    const redoIds = (await cells(engine)).map((x) => x.id);
    results.e = { undoStackBefore: before, afterPatch, afterUndo, tabIdsAfterUndo: tabIds, engineIdsAfterUndo: engineIds, engineIdsAfterRedo: redoIds };
    expect(redoIds).toEqual(['a', 'b', 'c', 'e1', 'mine']);
  });

  it('(f) latency of a round trip', async () => {
    await engineAddAgentCells(engine);
    await waitConverged();
    const N = 40;
    // tab edit -> relay -> engine applies -> ack -> tab: full round trip measured in the tab
    for (let i = 0; i < N; i++) {
      await tab.evaluate((i) => { const g = (window as any).__sync.ui.editor.graph; g.model.setValue(g.model.getCell('a'), 'v' + i); }, i);
      await waitUntil(async () => (await tab.evaluate(() => (window as any).__sync.roundTrips.length)) === i + 1, 'ack ' + i);
    }
    const rt: number[] = await tab.evaluate(() => (window as any).__sync.roundTrips);
    // engine -> tab one way and apply time for a small patch
    const oneWay: number[] = await tab.evaluate(() => (window as any).__sync.oneWay);

    // bigger patch: 100 vertices in one update
    const t0 = Date.now();
    await engine.evaluate(() => {
      const g = (window as any).__sync.ui.editor.graph;
      g.model.beginUpdate();
      try { for (let i = 0; i < 100; i++) g.insertVertex(g.getDefaultParent(), 'n' + i, 'N' + i, (i % 10) * 90, 200 + Math.floor(i / 10) * 60, 80, 40); } finally { g.model.endUpdate(); }
    });
    await waitUntil(async () => (await cells(tab)).length >= 104, '100 cells in tab');
    const big = Date.now() - t0;
    await waitConverged();
    results.f = {
      smallEdit_roundTripMs: { n: rt.length, median: +median(rt).toFixed(1), p95: +p95(rt).toFixed(1), max: +Math.max(...rt).toFixed(1) },
      enginePatch100Cells_toTabVisibleMs: big,
      note: 'round trip = local edit in tab until ack from engine (diffPages + clonePages + ws + patch on engine + ack)',
    };
    console.log('(f) result', JSON.stringify(results.f));
    expect(median(rt)).toBeLessThan(200);
  });
});
