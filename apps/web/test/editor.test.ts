import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser } from 'playwright-core';
import { BASE, EVIDENCE, launch, load, menuLabels, openMenu } from './helpers.ts';

const CLOUD = /google|drive|onedrive|dropbox|github|gitlab|trello|confluence|jira|notion|nextcloud|box\b|cloud|m365|teams|monday/i;

let browser: Browser;
beforeAll(async () => { browser = await launch(); });
afterAll(async () => { await browser.close(); });

describe('editor shell', () => {
  it('loads with no storage dialog and no cloud mode', async () => {
    const { context, page } = await load(browser);
    const state = await page.evaluate(() => {
      const w = window as any;
      return {
        dialog: w.pairdrawUi.dialog != null,
        dialogDom: document.querySelector('.geDialog') != null,
        mode: w.App.mode ?? null,
        clients: ['drive', 'oneDrive', 'dropbox', 'trello', 'notion', 'm365'].map((k) => w.pairdrawUi[k] != null),
        title: document.title,
      };
    });
    expect(state.dialog).toBe(false);
    expect(state.dialogDom).toBe(false);
    expect(state.mode).toBeNull();
    expect(state.clients.every((c) => c === false)).toBe(true);
    await page.screenshot({ path: `${EVIDENCE}01-editor-loaded.png` });
    await context.close();
  });

  it('File menu and its submenus have no cloud entries', async () => {
    const { context, page } = await load(browser);
    await openMenu(page, 'File');
    const top = (await menuLabels(page))[0];
    expect(top.length).toBeGreaterThan(5);

    const seen: Record<string, string[]> = { File: top };
    for (const name of ['Open from', 'Import from', 'Export as']) {
      await openMenu(page, 'File');
      await page.locator('tr.mxPopupMenuItem', { hasText: name }).first().click({ position: { x: 20, y: 8 } });
      await page.waitForTimeout(500);
      const menus = await menuLabels(page);
      seen[name] = menus[menus.length - 1];
      if (name === 'Open from') await page.screenshot({ path: `${EVIDENCE}02-file-menu-no-cloud.png` });
      await page.keyboard.press('Escape');
      await page.mouse.click(700, 500);
      await page.waitForTimeout(300);
    }
    console.log('File menu entries:', JSON.stringify(seen));

    for (const [menu, items] of Object.entries(seen)) {
      for (const item of items) expect(item, `${menu} > ${item}`).not.toMatch(CLOUD);
    }
    expect(seen['Open from']).toEqual(['Device...']);
    expect(seen['Import from']).toEqual(['Device...']);
    await context.close();
  });

  it('registers no service worker', async () => {
    const { context, page, requests } = await load(browser);
    await page.waitForTimeout(2000);
    const sw = await page.evaluate(async () => ({
      flag: (window as any).Editor.enableServiceWorker,
      regs: (await navigator.serviceWorker.getRegistrations()).length,
    }));
    expect(sw).toEqual({ flag: false, regs: 0 });
    expect(requests.filter((u) => /service-worker|workbox/.test(u))).toEqual([]);
    await context.close();
  });

  it('has an empty plugin list and loads no plugin file by default', async () => {
    const { context, page, requests } = await load(browser);
    const plugins = await page.evaluate(() => {
      const w = window as any;
      return { list: w.mxSettings.getPlugins(), loaded: Object.keys(w.App.pluginsLoaded) };
    });
    expect(plugins).toEqual({ list: [], loaded: [] });
    expect(requests.filter((u) => /\/plugins\//.test(u))).toEqual([]);
    await context.close();
  });

  it('allows only anonymize as an opt-in plugin', async () => {
    const on = await load(browser, '?pairdrawPlugins=anon');
    expect(on.requests.filter((u) => /\/plugins\//.test(u))).toEqual([`${BASE}/plugins/anonymize.js`]);
    await on.context.close();

    const off = await load(browser, '?pairdrawPlugins=trello;tr;ex;anon-not');
    expect(off.requests.filter((u) => /\/plugins\//.test(u))).toEqual([]);
    await off.context.close();
  });

  it('makes only 127.0.0.1 requests and the CSP blocks others', async () => {
    const { context, page, requests } = await load(browser);
    await openMenu(page, 'File');
    await page.keyboard.press('Escape');
    await openMenu(page, 'Help');
    await page.keyboard.press('Escape');

    const urls = requests.filter((u) => !/^(data|blob):/.test(u));
    const hosts = [...new Set(urls.map((u) => new URL(u).host))];
    console.log(`requests: ${urls.length}, hosts: ${JSON.stringify(hosts)}`);
    expect(urls.length).toBeGreaterThan(5);
    expect(hosts).toEqual([new URL(BASE).host]);

    const doc = await page.request.get(`${BASE}/index.html`);
    expect(doc.headers()['content-security-policy']).toContain("connect-src 'self'");
    const blocked = await page.evaluate(() => fetch('https://example.com/').then(() => 'sent', () => 'blocked'));
    expect(blocked).toBe('blocked');
    await context.close();
  });
});

describe('More Shapes', () => {
  it('opens the full dialog with previews, without leaving 127.0.0.1', async () => {
    const { context, page, requests } = await load(browser);
    const before = requests.length;
    await page.click('text=More Shapes');
    await page.waitForTimeout(1500);
    const box = (await page.locator('.geDialog').last().boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(600); // offline drawio would show 408 x 308
    expect(box.height).toBeGreaterThanOrEqual(400);
    expect(await page.locator('.geDialog').last().locator('text=Standard').count()).toBeGreaterThan(0);
    expect(requests.slice(before).filter((u) => !u.startsWith(BASE))).toEqual([]);
    await page.screenshot({ path: `${EVIDENCE}11-more-shapes.png` });
    await context.close();
  });
});
