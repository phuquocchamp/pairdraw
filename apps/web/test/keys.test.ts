import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright-core';
import { BASE, EVIDENCE, cells, center, launch, load, reset, selection, tool } from './helpers.ts';

let browser: Browser;
beforeAll(async () => { browser = await launch(); });
afterAll(async () => { await browser.close(); });

const graphEval = <T,>(page: Page, fn: (g: any, ui: any) => T): Promise<T> =>
  page.evaluate(`(${fn.toString()})(window.pairdrawUi.editor.graph, window.pairdrawUi)`) as Promise<T>;

describe('Excalidraw preset (default)', () => {
  let page: Page;
  let close: () => Promise<void>;
  beforeAll(async () => {
    const l = await load(browser);
    page = l.page;
    close = () => l.context.close();
  });
  afterAll(async () => { await close(); });
  beforeEach(async () => { await reset(page); });

  it('uses the excalidraw preset by default', async () => {
    const n = await page.evaluate(() => (window as any).Editor.keyboardShortcuts.length);
    expect(n).toBeGreaterThan(30);
  });

  for (const key of ['r', '2']) {
    it(`${key}: arms the rectangle tool, Enter inserts it and edits its label`, async () => {
      await page.keyboard.press(key);
      expect(await tool(page)).toBe('rectangle');
      expect(await cells(page)).toHaveLength(0);
      await page.keyboard.press('Enter');
      expect(await graphEval(page, (g) => g.isEditing())).toBe(true);
      const [c] = await selection(page);
      expect(c.shape).not.toBe('rhombus');
      expect(c.shape).not.toBe('ellipse');
      expect(c.style).toContain('rounded=1'); // rounded corners, as in Excalidraw
      expect(c.edge).toBe(false);
      expect(await cells(page)).toHaveLength(1);
      expect(await tool(page)).toBe('select');
    });
  }

  for (const key of ['d', '3']) {
    it(`${key}: rhombus`, async () => {
      await page.keyboard.press(key);
      expect(await tool(page)).toBe('rhombus');
      await page.keyboard.press('Enter');
      const [c] = await selection(page);
      expect(c.shape).toBe('rhombus');
    });
  }

  for (const key of ['o', '4']) {
    it(`${key}: ellipse`, async () => {
      await page.keyboard.press(key);
      expect(await tool(page)).toBe('ellipse');
      await page.keyboard.press('Enter');
      const [c] = await selection(page);
      expect(c.shape).toBe('ellipse');
    });
  }

  for (const key of ['a', '5']) {
    it(`${key}: arrow (edge with arrowhead)`, async () => {
      await page.keyboard.press(key);
      expect(await tool(page)).toBe('arrow');
      await page.keyboard.press('Enter');
      const [c] = await selection(page);
      expect(c.edge).toBe(true);
      expect(c.style).not.toContain('endArrow=none');
    });
  }

  for (const key of ['l', '6']) {
    it(`${key}: line (edge without arrowhead)`, async () => {
      await page.keyboard.press(key);
      expect(await tool(page)).toBe('line');
      await page.keyboard.press('Enter');
      const [c] = await selection(page);
      expect(c.edge).toBe(true);
      expect(c.style).toContain('endArrow=none');
    });
  }

  for (const key of ['t', '8']) {
    it(`${key}: arms the text tool, Enter inserts text and edits it`, async () => {
      await page.keyboard.press(key);
      expect(await tool(page)).toBe('text');
      expect(await cells(page)).toHaveLength(0);
      await page.keyboard.press('Enter');
      const [c] = await selection(page);
      expect(c.style).toContain('text');
      expect(await graphEval(page, (g) => g.isEditing())).toBe(true);
      expect(await tool(page)).toBe('select');
    });
  }

  it('t then a click: inserts text at the click and edits it', async () => {
    await page.keyboard.press('t');
    const box = (await page.locator('.geDiagramContainer').boundingBox())!;
    const at = { x: box.x + box.width / 2 + 100, y: box.y + box.height / 2 + 60 };
    await page.mouse.click(at.x, at.y);
    const [c] = await selection(page);
    expect(c.style).toContain('text');
    expect(await graphEval(page, (g) => g.isEditing())).toBe(true);
    const r = await graphEval(page, (g) => { const s = g.view.getState(g.getSelectionCell()); const o = g.container.getBoundingClientRect(); return { x: o.left + s.getCenterX() - g.container.scrollLeft, y: o.top + s.getCenterY() - g.container.scrollTop }; });
    expect(Math.abs(r.x - at.x)).toBeLessThan(12);
    expect(Math.abs(r.y - at.y)).toBeLessThan(12);
    expect(await tool(page)).toBe('select');
  });

  for (const key of ['p', '7']) {
    it(`${key}: freehand drawing mode`, async () => {
      await page.keyboard.press(key);
      expect(await graphEval(page, (_g, ui) => ui.freehandWindow.isDrawing())).toBe(true);
      expect(await tool(page)).toBe('freehand');
      await page.keyboard.press('v');
      expect(await graphEval(page, (_g, ui) => ui.freehandWindow.isDrawing())).toBe(false);
    });
  }

  for (const key of ['e', '0']) {
    it(`${key}: eraser tool deletes the clicked cell`, async () => {
      await page.keyboard.press('r');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(200); // the label editor needs a moment to take focus
      await page.keyboard.press('Escape'); // stops label editing, keeps the selection
      const [c] = await selection(page);
      await page.keyboard.press('Escape');
      await page.keyboard.press(key);
      expect(await tool(page)).toBe('eraser');
      const p = await center(page, c.id);
      await page.mouse.click(p.x, p.y);
      expect(await cells(page)).toHaveLength(0);
    });
  }

  for (const key of ['v', '1']) {
    it(`${key}: select tool leaves hand mode`, async () => {
      await page.keyboard.press('h');
      expect(await graphEval(page, (_g, ui) => ui.isPanMode())).toBe(true);
      await page.keyboard.press(key);
      expect(await graphEval(page, (_g, ui) => ui.isPanMode())).toBe(false);
      expect(await tool(page)).toBe('select');
    });
  }

  it('h: hand tool turns pan mode on', async () => {
    await page.keyboard.press('h');
    expect(await graphEval(page, (_g, ui) => ui.isPanMode())).toBe(true);
    expect(await tool(page)).toBe('hand');
  });

  it('letter tool keys work while a cell is selected (drawio would type a label)', async () => {
    await page.keyboard.press('r');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200); // the label editor needs a moment to take focus
    await page.keyboard.press('Escape');
    expect(await selection(page)).toHaveLength(1);
    await page.keyboard.press('d');
    expect(await tool(page)).toBe('rhombus');
    expect(await graphEval(page, (g) => g.isEditing())).toBe(false);
    expect((await cells(page))[0].value).toBe('');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200); // the label editor needs a moment to take focus
    await page.keyboard.press('Escape');
    const all = await cells(page);
    expect(all).toHaveLength(2);
    expect(all[1].shape).toBe('rhombus');
    expect(await graphEval(page, (g) => g.isEditing())).toBe(false);
  });

  it('q: tool lock repeats the tool on canvas clicks, off by default', async () => {
    await page.keyboard.press('r');
    await page.mouse.click(400, 600); // a click inserts the armed tool at its default size
    expect(await cells(page)).toHaveLength(1);
    expect(await tool(page)).toBe('select'); // no lock: back to select
    await page.mouse.click(900, 300);
    expect(await cells(page)).toHaveLength(1); // so the next click on empty canvas adds nothing

    await page.keyboard.press('q');
    expect(await graphEval(page, (_g, ui) => ui.pairdrawToolLock)).toBe(true);
    await page.keyboard.press('o');
    expect(await tool(page)).toBe('ellipse'); // lock keeps the tool
    await page.mouse.click(900, 650);
    await page.mouse.click(500, 700);
    const all = await cells(page);
    expect(all).toHaveLength(3); // o only arms the tool, each click adds one
    expect(all.slice(1).every((c) => c.shape === 'ellipse')).toBe(true);

    await page.keyboard.press('v');
    expect(await tool(page)).toBe('select');
    await page.keyboard.press('q');
    expect(await graphEval(page, (_g, ui) => ui.pairdrawToolLock)).toBe(false);
  });

  it('toolbar tool group: badges, centered between the toolbar groups, clicks run the tools', async () => {
    const info = await page.evaluate(() => {
      const group = document.querySelector('.dg-tools')!;
      const box = (e: Element | null) => e!.getBoundingClientRect();
      const main = document.querySelector('.geToolbarContainer .geToolbar:not(.geToolbarEnd)');
      const end = document.querySelector('.geToolbarEnd');
      return {
        badges: [...group.querySelectorAll('.dg-tool-key')].map((k) => k.textContent),
        titles: [...group.querySelectorAll('.dg-tool')].map((b) => (b as HTMLElement).title),
        gapLeft: box(group).left - box(main).right,
        gapRight: box(end).left - parseFloat(getComputedStyle(end!).marginLeft) - box(group).right, // free space ends at the end group's margin
      };
    });
    expect(info.badges).toEqual(['Q', 'H', '1', '2', '3', '4', '5', '6', '7', '8', '0']);
    expect(info.titles[2]).toBe('Selection (V or 1)');
    expect(info.titles[3]).toBe('Rectangle (R or 2)');
    expect(info.gapLeft).toBeGreaterThan(20);
    expect(Math.abs(info.gapLeft - info.gapRight)).toBeLessThan(2);

    const pressed = () => page.evaluate(() =>
      [...document.querySelectorAll('.dg-tool[aria-pressed="true"]')].map((b) => b.getAttribute('aria-label')!.split(',')[0]));
    expect(await pressed()).toEqual(['Selection']);

    await page.click('.dg-tool[aria-label^="Rectangle"]');
    expect(await pressed()).toEqual(['Rectangle']); // a click arms the tool
    expect(await cells(page)).toHaveLength(0);
    await page.mouse.click(700, 500);
    expect(await cells(page)).toHaveLength(1);
    expect(await pressed()).toEqual(['Selection']);
    await page.click('.dg-tool[aria-label^="Keep tool active"]');
    await page.click('.dg-tool[aria-label^="Ellipse"]');
    expect(await pressed()).toEqual(['Keep tool active', 'Ellipse']);
    await page.screenshot({ path: `${EVIDENCE}06-tool-group.png`, clip: { x: 0, y: 0, width: 1440, height: 120 } });
    await page.keyboard.press('h'); // the key and the button stay in step
    expect(await pressed()).toEqual(['Keep tool active', 'Hand (pan)']);
    await page.click('.dg-tool[aria-label^="Keep tool active"]');
    expect(await graphEval(page, (_g, ui) => ui.pairdrawToolLock)).toBe(false);
  });

  const geometry = (page: Page) => page.evaluate(() => {
    const g = (window as any).pairdrawUi.editor.graph;
    return g.model.getChildCells(g.getDefaultParent()).map((c: any) => ({
      id: c.id, x: c.geometry.x, y: c.geometry.y, w: c.geometry.width, h: c.geometry.height,
      source: c.source?.id ?? null, target: c.target?.id ?? null,
    }));
  });
  const dragOn = async (x1: number, y1: number, x2: number, y2: number) => {
    await page.mouse.move(x1, y1);
    await page.mouse.down();
    await page.mouse.move(x2, y2, { steps: 6 });
    await page.mouse.up();
  };

  it('drag with an armed shape tool draws it at the dragged size, as one undo step', async () => {
    await page.keyboard.press('2');
    await dragOn(500, 300, 700, 400);
    const [r] = await geometry(page);
    expect(Math.abs(r.w - 200)).toBeLessThanOrEqual(10); // zoom 1, grid snap 10
    expect(Math.abs(r.h - 100)).toBeLessThanOrEqual(10);
    expect((await cells(page))[0].shape).not.toBe('ellipse');
    expect(await tool(page)).toBe('select');
    expect(await graphEval(page, (g) => g.getSelectionCount())).toBe(1);
    await page.evaluate(() => (window as any).pairdrawUi.actions.get('undo').funct());
    expect(await cells(page)).toHaveLength(0);

    await page.keyboard.press('4'); // dragging up and left works too
    await dragOn(800, 500, 650, 350);
    const [e] = await geometry(page);
    expect(Math.abs(e.w - 150)).toBeLessThanOrEqual(10);
    expect((await cells(page))[0].shape).toBe('ellipse');
    await page.screenshot({ path: `${EVIDENCE}07-drag-to-draw.png` });
  });

  it('a dragged arrow attaches to the shapes at both ends, a free end stays a point', async () => {
    await page.keyboard.press('r');
    await page.mouse.click(450, 350);
    await page.keyboard.press('r');
    await page.mouse.click(850, 350);
    const [a, b] = await geometry(page);
    const pa = await center(page, a.id);
    const pb = await center(page, b.id);
    await page.keyboard.press('5');
    await dragOn(pa.x, pa.y, pb.x, pb.y);
    const arrow = (await geometry(page))[2];
    expect([arrow.source, arrow.target]).toEqual([a.id, b.id]);
    expect((await cells(page))[2].edge).toBe(true);

    await page.keyboard.press('6');
    await dragOn(pb.x, pb.y, pb.x + 150, pb.y + 200);
    const line = (await geometry(page))[3];
    expect([line.source, line.target]).toEqual([b.id, null]);
    expect((await cells(page))[3].style).toContain('endArrow=none');
    await page.screenshot({ path: `${EVIDENCE}08-drag-arrow-attached.png` });
  });

  it('a drag with the lock on keeps the tool, Escape disarms, no tool armed means a rubberband drag', async () => {
    await page.keyboard.press('q');
    await page.keyboard.press('3');
    await dragOn(450, 250, 550, 330);
    await dragOn(700, 250, 800, 330);
    expect((await cells(page)).map((c) => c.shape)).toEqual(['rhombus', 'rhombus']);
    expect(await tool(page)).toBe('rhombus');
    await page.keyboard.press('Escape');
    expect(await tool(page)).toBe('select');
    await page.keyboard.press('q');
    await dragOn(400, 200, 900, 400); // select tool: drawio's rubberband selects both
    expect(await cells(page)).toHaveLength(2);
    expect(await graphEval(page, (g) => g.getSelectionCount())).toBe(2);
  });

  it('zoom controls sit at the bottom left of the canvas, stacked: zoom in, zoom level, zoom out', async () => {
    const z = await page.evaluate(() => {
      const box = document.querySelector('.dg-zoom')!;
      const canvas = (window as any).pairdrawUi.diagramContainer.getBoundingClientRect();
      const r = box.getBoundingClientRect();
      const kids = [...box.children].map((e) => ({ input: e.classList.contains('geZoomInput'), title: e.getAttribute('title') ?? '', top: e.getBoundingClientRect().top }));
      return { kids, left: r.left - canvas.left, bottom: canvas.bottom - r.bottom, inToolbar: document.querySelector('.geToolbarContainer .geZoomInput') != null };
    });
    expect(z.inToolbar).toBe(false);
    expect(z.kids.map((k) => k.input)).toEqual([false, true, false]);
    expect(z.kids[0].title).toMatch(/^Zoom In/i);
    expect(z.kids[2].title).toMatch(/^Zoom Out/i);
    expect(z.kids[0].top).toBeLessThan(z.kids[1].top);
    expect(z.kids[1].top).toBeLessThan(z.kids[2].top);
    expect(z.left).toBeGreaterThan(0);
    expect(z.left).toBeLessThan(40);
    expect(z.bottom).toBeGreaterThan(0);
    expect(z.bottom).toBeLessThan(40);

    const scale = () => graphEval(page, (g) => g.view.scale);
    // drawio applies zoom clicks after a delay (about a second): wait for the scale to change
    const settle = (more: boolean) => page.waitForFunction((m) => { const s = (window as any).pairdrawUi.editor.graph.view.scale; return m ? s > 1 : s < 1; }, more, { timeout: 5000 });
    await page.click('.dg-zoom > a.geButton >> nth=0');
    await settle(true);
    expect(await page.inputValue('.dg-zoom .geZoomInput')).toBe(`${Math.round((await scale()) * 100)}%`);
    await page.click('.dg-zoom > a.geButton >> nth=1');
    await page.click('.dg-zoom > a.geButton >> nth=1');
    await settle(false);
    await page.waitForTimeout(300); // the zoom input updates after the view
    await page.screenshot({ path: `${EVIDENCE}09-zoom-bottom-left.png` });
    await page.click('.dg-zoom .geZoomInput'); // drawio's zoom menu, fully on screen
    await page.waitForTimeout(100);
    const menu = (await page.locator('.mxPopupMenu').last().boundingBox())!;
    const group = (await page.locator('.dg-zoom').boundingBox())!;
    expect(menu.y).toBeGreaterThanOrEqual(0);
    expect(menu.y + menu.height).toBeLessThanOrEqual(900);
    expect(menu.x).toBeGreaterThanOrEqual(group.x + group.width); // beside the group, not over it
    await page.screenshot({ path: `${EVIDENCE}10-zoom-menu.png` });
    await page.keyboard.press('Escape');
  });

  it('Tab and Shift+Tab cycle rectangle, rhombus, ellipse', async () => {
    await page.keyboard.press('r');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200); // the label editor needs a moment to take focus
    await page.keyboard.press('Escape');
    const seq: (string | null)[] = [];
    for (const k of ['Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab']) {
      await page.keyboard.press(k);
      seq.push((await selection(page))[0].shape);
    }
    expect(seq).toEqual(['rhombus', 'ellipse', 'rectangle', 'ellipse', 'rhombus']);
  });

  it('Tab keeps its normal focus behavior with an empty selection', async () => {
    await page.keyboard.press('Tab');
    expect(await cells(page)).toHaveLength(0);
    const inDiagram = await page.evaluate(() => (window as any).pairdrawUi.editor.graph.container.contains(document.activeElement));
    expect(inDiagram).toBe(false);
  });

  it('Shift+1 fits all, Shift+2 fits the selection', async () => {
    await graphEval(page, (g) => {
      g.insertVertex(g.getDefaultParent(), 'a', '', 0, 0, 120, 60);
      g.insertVertex(g.getDefaultParent(), 'b', '', 2500, 1800, 120, 60);
      g.clearSelection();
    });
    await page.mouse.click(700, 400);
    const inView = () => graphEval(page, (g) => {
      const r = g.container.getBoundingClientRect();
      return ['a', 'b'].every((id) => {
        const s = g.view.getState(g.model.getCell(id));
        const x = s.x - g.container.scrollLeft, y = s.y - g.container.scrollTop;
        return x >= 0 && y >= 0 && x + s.width <= r.width && y + s.height <= r.height;
      });
    });
    expect(await inView()).toBe(false);
    await page.keyboard.press('Shift+1');
    await page.waitForTimeout(300);
    expect(await inView()).toBe(true);
    const fitAllScale = await graphEval(page, (g) => g.view.scale);
    expect(fitAllScale).toBeLessThan(1);

    await graphEval(page, (g) => g.setSelectionCell(g.model.getCell('a')));
    await page.keyboard.press('Shift+2');
    await page.waitForTimeout(300);
    const sel = await graphEval(page, (g) => {
      const r = g.container.getBoundingClientRect();
      const s = g.view.getState(g.model.getCell('a'));
      return { scale: g.view.scale, w: s.width, ch: r.height, x: s.x - g.container.scrollLeft, y: s.y - g.container.scrollTop };
    });
    expect(sel.scale).toBeGreaterThan(fitAllScale);
    expect(sel.x).toBeGreaterThanOrEqual(0);
    expect(sel.y).toBeGreaterThanOrEqual(0);
  });

  it('Alt+z: zen mode hides the side panels and toggles back', async () => {
    const panels = () => graphEval(page, (_g, ui) => ({ format: ui.isFormatPanelVisible(), shapes: ui.isShapesPanelVisible() }));
    expect(await panels()).toEqual({ format: true, shapes: true });
    await page.keyboard.press('Alt+z');
    await page.waitForTimeout(900);
    expect(await panels()).toEqual({ format: false, shapes: false });
    await page.screenshot({ path: `${EVIDENCE}05-zen-mode.png` });
    await page.keyboard.press('Alt+z');
    await page.waitForTimeout(900);
    expect(await panels()).toEqual({ format: true, shapes: true });
  });

  it('agent keys log and dispatch a CustomEvent, replacing drawio Ctrl+K and Ctrl+Shift+L', async () => {
    await page.keyboard.press('r');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200); // the label editor needs a moment to take focus
    await page.keyboard.press('Escape');
    const [c] = await selection(page);
    await page.evaluate(() => {
      const w = window as any;
      w.__events = [];
      for (const n of ['ask', 'accept', 'reject', 'nextChange', 'prevChange', 'notes']) {
        window.addEventListener(`pairdraw:${n}`, (e) => w.__events.push([n, (e as CustomEvent).detail.selection]));
      }
    });
    for (const k of ['ControlOrMeta+k', 'Alt+Enter', 'Alt+Backspace', ']', '[', 'ControlOrMeta+Shift+L']) {
      await page.keyboard.press(k);
    }
    const events = await page.evaluate(() => (window as any).__events);
    expect(events).toEqual([
      ['ask', [c.id]], ['accept', [c.id]], ['reject', [c.id]],
      ['nextChange', [c.id]], ['prevChange', [c.id]], ['notes', [c.id]],
    ]);
    // drawio's own handlers (tags dialog, layers dialog, delete) did not run
    expect(await graphEval(page, (_g, ui) => ui.dialog == null)).toBe(true);
    expect(await cells(page)).toHaveLength(1);
  });
});

describe('keyboard-only diagram', () => {
  it('builds a small flow with the keyboard', async () => {
    const { context, page } = await load(browser);
    await reset(page);
    const type = async (text: string) => {
      await page.keyboard.press('Enter');
      await page.waitForTimeout(200); // the editor needs a moment to take focus
      await page.keyboard.press('ControlOrMeta+a'); // clones carry the old label
      await page.keyboard.type(text);
      await page.keyboard.press('Escape'); // applies the label, keeps the selection
    };
    await page.keyboard.press('r');
    await type('Start');
    await page.keyboard.press('Alt+Shift+ArrowRight'); // drawio: clone to the right and connect
    await type('Check');
    await page.keyboard.press('Tab'); // rectangle -> rhombus
    await page.keyboard.press('Alt+Shift+ArrowRight');
    await type('Done');
    await page.keyboard.press('Tab'); // the clone is a rhombus: rhombus -> ellipse
    await page.keyboard.press('Alt+Shift+ArrowDown');
    await type('Log');
    await page.keyboard.press('Escape');
    await page.keyboard.press('t'); // free text
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    await page.keyboard.type('built with keys only');
    await page.keyboard.press('Escape');
    for (let i = 0; i < 14; i++) await page.keyboard.press('Shift+ArrowDown'); // 10 px per press
    await page.waitForTimeout(700); // drawio commits a keyboard move after 400 ms
    await page.keyboard.press('Escape');
    await page.keyboard.press('Shift+1');
    await page.waitForTimeout(500);

    const all = await cells(page);
    const vertices = all.filter((c) => !c.edge);
    expect(vertices.map((c) => c.value.replace(/<[^>]*>/g, '')).sort()).toEqual(
      ['Check', 'Done', 'Log', 'Start', 'built with keys only'].sort(),
    );
    expect(all.filter((c) => c.edge).length).toBeGreaterThanOrEqual(3);
    const shapeOf = (label: string) => vertices.find((c) => c.value.includes(label))!.shape;
    expect(shapeOf('Check')).toBe('rhombus');
    expect(shapeOf('Done')).toBe('ellipse');
    await page.screenshot({ path: `${EVIDENCE}03-shapes-drawn-with-keys.png` });
    await context.close();
  });

  it('shows the Help > Keyboard Shortcuts sheet without leaving 127.0.0.1', async () => {
    const { context, page, requests } = await load(browser);
    await page.evaluate(() => {
      const w = window as any;
      w.pairdrawUi.showShortcutsSheet(w.ShortcutsSheet.skins.classic); // what Help > Keyboard Shortcuts calls
    });
    await page.waitForTimeout(1000);
    expect(await page.locator('.geShortcutRow').count()).toBeGreaterThan(10);
    await page.screenshot({ path: `${EVIDENCE}04-help-or-shortcuts.png` });
    expect(requests.every((u) => /^(data|blob):/.test(u) || new URL(u).host === new URL(BASE).host)).toBe(true);
    await context.close();
  });
});

describe('draw.io classic preset (?keys=classic)', () => {
  let page: Page;
  let close: () => Promise<void>;
  beforeAll(async () => {
    const l = await load(browser, '?keys=classic');
    page = l.page;
    close = () => l.context.close();
  });
  afterAll(async () => { await close(); });
  beforeEach(async () => { await reset(page); });

  it('has only the agent shortcuts configured', async () => {
    const actions = await page.evaluate(() => (window as any).Editor.keyboardShortcuts.map((k: any) => k.action));
    expect(actions.sort()).toEqual(['pairdrawAccept', 'pairdrawActivity', 'pairdrawAsk', 'pairdrawNextChange', 'pairdrawNotes', 'pairdrawPrevChange', 'pairdrawReject']);
  });

  it('keeps drawio defaults: d is rectangle, r is rhombus, c is edge, digits do nothing', async () => {
    await page.keyboard.press('d');
    expect((await selection(page))[0].shape).not.toBe('rhombus');
    await page.keyboard.press('Escape');
    await page.keyboard.press('r');
    expect((await selection(page))[0].shape).toBe('rhombus');
    await page.keyboard.press('Escape');
    await page.keyboard.press('c');
    expect((await selection(page))[0].edge).toBe(true);
    await page.keyboard.press('Escape');
    const before = (await cells(page)).length;
    await page.keyboard.press('3');
    expect((await cells(page)).length).toBe(before);
  });

  it('shows no tool group', async () => {
    expect(await page.locator('.dg-tools').count()).toBe(0);
  });

  it('agent keys still dispatch events', async () => {
    await page.evaluate(() => {
      (window as any).__n = 0;
      window.addEventListener('pairdraw:ask', () => (window as any).__n++);
    });
    await page.keyboard.press('ControlOrMeta+k');
    expect(await page.evaluate(() => (window as any).__n)).toBe(1);
  });
});
