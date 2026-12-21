import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright-core';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BASE, launch, load, openMenu } from './helpers.ts';

const OUT = fileURLToPath(new URL('../../../evidence/F5-brand-lock/', import.meta.url));
const VENDOR_LICENSE = fileURLToPath(new URL('../../../vendor/drawio/LICENSE', import.meta.url));
const ASSETS = fileURLToPath(new URL('../../../assets/brand/', import.meta.url));
const asset = (f: string) => readFileSync(ASSETS + f);
// Bytes of a URL as served by the web server (outside the browser, so no cache or CSP involved).
const served = async (u: string) => Buffer.from(await (await fetch(new URL(u, BASE + '/'))).arrayBuffer());
const BANNED = /draw\.io|diagrams\.net|drawio/i;

let browser: Browser;
beforeAll(async () => { browser = await launch(); });
afterAll(async () => { await browser.close(); });

// Visible text plus the attributes a user can see or hover (title, alt, aria-label, placeholder) and link targets.
const surface = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const out: string[] = [document.title];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      const t = (w.currentNode.textContent ?? '').trim();
      if (t && w.currentNode.parentElement?.closest('noscript, script, style') == null) out.push(t);
    }
    for (const e of document.querySelectorAll('*')) {
      for (const a of ['title', 'alt', 'aria-label', 'placeholder', 'href']) {
        const v = e.getAttribute(a);
        if (v) out.push(v);
      }
    }
    return out;
  });

const offenders = async (page: Page) => (await surface(page)).filter((t) => BANNED.test(t));

describe('branding', () => {
  it('title, logo, splash and links carry the Pairdraw brand', async () => {
    const { context, page } = await load(browser);
    expect(await page.title()).toContain('Pairdraw');
    expect(await offenders(page)).toEqual([]);

    const logo = await page.evaluate(() => {
      const el = document.querySelector('.geAppIcon') as HTMLElement;
      const c = getComputedStyle(el);
      return { bg: c.backgroundImage, color: c.backgroundColor, size: c.backgroundSize, label: el.getAttribute('aria-label') };
    });
    expect(logo.bg).toContain('/brand/svg/mark.svg'); // light UI
    expect(logo.color).not.toBe('rgb(240, 135, 5)'); // drawio orange tile is gone
    expect(logo.size).toBe('24px 24px'); // >= 24 px, so mark.svg and not icon-small
    expect(logo.label).toBe('Pairdraw');
    expect(await served('/brand/svg/mark.svg')).toEqual(asset('svg/mark.svg'));
    expect(await served('/brand/svg/mark-white.svg')).toEqual(asset('svg/mark-white.svg'));

    await page.screenshot({ path: `${OUT}brand-editor.png` });
    await context.close();
  });

  it('menus and dialogs show no drawio branding', async () => {
    const { context, page } = await load(browser);
    for (const name of ['File', 'Edit', 'View', 'Arrange', 'Extras', 'Help']) {
      await openMenu(page, name);
      expect(await offenders(page), `${name} menu`).toEqual([]);
      await page.keyboard.press('Escape');
      await page.mouse.click(700, 500);
    }
    // Help > Keyboard Shortcuts dialog, Extras > Configuration, File > Properties
    await page.evaluate(() => (window as any).pairdrawUi.actions.get('keyboardShortcuts').funct());
    await page.waitForTimeout(500);
    expect(await offenders(page), 'shortcuts dialog').toEqual([]);
    await page.keyboard.press('Escape');
    await page.evaluate(() => (window as any).pairdrawUi.actions.get('properties').funct());
    await page.waitForTimeout(500);
    expect(await offenders(page), 'properties dialog').toEqual([]);
    await context.close();
  });

  it('favicon, icons and manifest served are the brand kit files', async () => {
    const { context, page } = await load(browser);
    const links = await page.evaluate(() =>
      [...document.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"]')].map((l) => (l as HTMLLinkElement).href));
    const expected: Record<string, string> = {
      '/favicon.ico': 'favicon.ico',
      '/brand/png/icon-32.png': 'png/icon-32.png',
      '/brand/png/icon-192.png': 'png/icon-192.png',
      '/brand/png/apple-touch-icon.png': 'png/apple-touch-icon.png',
    };
    expect(links.map((l) => new URL(l).pathname).sort()).toEqual(Object.keys(expected).sort());
    for (const [path, file] of Object.entries(expected)) expect(await served(path), path).toEqual(asset(file));
    // old drawio favicon path and drawio's own manifest are replaced too
    expect(await served('/images/manifest.json')).toEqual(await served('/pairdraw-manifest.json'));

    const manifest = await page.evaluate(async () => {
      const href = (document.querySelector('link[rel=manifest]') as HTMLLinkElement).href;
      return (await fetch(href)).json();
    });
    expect(manifest.name).toBe('Pairdraw');
    expect(JSON.stringify(manifest)).not.toMatch(BANNED);
    const want = ['png/icon-192.png', 'png/icon-512.png', 'png/icon-maskable-512.png'];
    expect(manifest.icons.map((i: any) => i.src)).toEqual(want.map((f) => '/brand/' + f));
    for (const f of want) expect(await served('/brand/' + f), f).toEqual(asset(f));
    await context.close();
  });

  it('dark mode uses the white mark', async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
    const page = await context.newPage();
    await page.goto(`${BASE}/?dark=1`);
    await page.waitForFunction(() => (window as any).pairdrawUi?.editor?.graph != null, null, { timeout: 30_000 });
    expect(await page.evaluate(() => (window as any).Editor.isDarkMode())).toBe(true);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.geAppIcon')!).backgroundImage)).toContain('mark-white.svg');
    await context.close();
  });

  it('makes no request outside 127.0.0.1', async () => {
    const { context, page, requests } = await load(browser);
    await openMenu(page, 'Help');
    await page.keyboard.press('Escape');
    await page.mouse.click(700, 500);
    await page.evaluate(() => (window as any).pairdrawUi.appIcon.click());
    await page.waitForTimeout(800);
    const hosts = new Set(requests.filter((u) => !u.startsWith('data:') && !u.startsWith('blob:')).map((u) => new URL(u).host));
    expect([...hosts]).toEqual([new URL(BASE).host]);
    await context.close();
  });
});

describe('about page', () => {
  it('Help > About Pairdraw opens the local attribution page with the license', async () => {
    const { context, page } = await load(browser);
    await openMenu(page, 'Help');
    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      page.locator('tr.mxPopupMenuItem', { hasText: 'About Pairdraw' }).first().click({ position: { x: 20, y: 8 } }),
    ]);
    await popup.waitForLoadState('load');
    expect(new URL(popup.url()).host).toBe(new URL(BASE).host);
    expect(await popup.title()).toBe('About Pairdraw');
    const text = await popup.innerText('body');
    expect(text).toMatch(/Apache License, Version 2\.0/);
    expect(text).toMatch(/JGraph Ltd/);
    expect(text).toMatch(/unmodified/);
    await popup.setViewportSize({ width: 1440, height: 900 });
    await popup.screenshot({ path: `${OUT}brand-about.png` });

    const logoSrc = await popup.evaluate(() => (document.querySelector('img.brand-logo') as HTMLImageElement).currentSrc);
    expect(await served(logoSrc)).toEqual(asset('svg/logo-horizontal.svg'));
    expect(await served('/brand/svg/logo-horizontal-white.svg')).toEqual(asset('svg/logo-horizontal-white.svg'));
    const license = await popup.evaluate(async () => (await fetch('/licenses/drawio-LICENSE')).text());
    expect(license).toBe(readFileSync(VENDOR_LICENSE, 'utf8'));
    const notice = await popup.evaluate(async () => (await fetch('/NOTICE.txt')).text());
    expect(notice).toMatch(/Apache License, Version 2\.0/);
    await context.close();
  });
});
