import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readFile, open as openFile, rename, mkdir, unlink } from "node:fs/promises";
import { existsSync, statSync, createReadStream } from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { Patch, type DiagramSpec, type Issue, type MeasuredScene, type PatchResult } from "@diagent/spec";
import * as lint from "@diagent/lint";
import type { EngineApi, EngineSync, PatchHooks } from "./engine-api.ts";
import { bridgeScriptPath } from "../../../packages/bridge/src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const syncScriptPath = join(here, "engine-sync.js");
const DRAWIO_ROOT = resolve(here, "../../../vendor/drawio/src/main/webapp");

// Offline and local: no cloud storage backends, plugins, service worker or splash.
const URL_PARAMS = "offline=1&local=1&stealth=1&splash=0&plugins=0&gapi=0&od=0&gh=0&gl=0&tr=0&lang=en";

const BLANK = `<mxfile><diagram id="page-1" name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>`;

const MIME: Record<string, string> = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".json": "application/json", ".xml": "text/xml", ".png": "image/png", ".gif": "image/gif",
  ".ico": "image/x-icon", ".txt": "text/plain", ".woff2": "font/woff2",
};

// drawio keeps its EditorUi private. App.main hands it to a callback, so the init script wraps App.main
// (before app.min.js runs) to capture the instance. Draw.loadPlugin is not defined in this mode.
// Written as a string: tsx/esbuild would inject helpers (__name) into serialized functions.
const CAPTURE_UI = `(() => {
  let app;
  Object.defineProperty(window, "App", {
    configurable: true,
    get: () => app,
    set(v) {
      app = v;
      let main;
      Object.defineProperty(v, "main", {
        configurable: true,
        get: () => main,
        set(f) {
          main = function (cb, cu) {
            return f.call(this, (ui) => { window.__diagentUi = ui; if (cb) cb(ui); }, cu);
          };
        },
      });
    },
  });
})();`;

// lintScene (L1) lands in packages/lint separately: a missing export means "no L1 yet".
type SceneLint = (scene: MeasuredScene) => Issue[];
const lintScene = (lint as unknown as { lintScene?: SceneLint }).lintScene;
export const hasLintScene = typeof lintScene === "function";

export interface EngineOptions {
  port?: number; // default 4801; 0 picks a free port
  webroot?: string;
}

export class Engine {
  private server?: Server;
  private browser?: Browser;
  private context?: BrowserContext;
  private pages = new Map<string, Page>();
  private renderPage?: Page;
  private bridgeSource?: string;
  private syncSource?: string;
  // Text of each file as last read from or written to disk. A different text on disk means an external change.
  private disk = new Map<string, string | null>();
  private reloaded = new Set<string>(); // files reloaded from disk since the last takeDiff
  readonly blockedRequests: string[] = [];
  port: number;
  startupMs = 0;
  private opts: EngineOptions;

  // No parameter property: Node's type stripping (used by `node main.ts`) rejects it.
  constructor(opts: EngineOptions = {}) {
    this.opts = opts;
    this.port = opts.port ?? 4801;
  }

  /** Starts the static server and Chromium. Returns once the browser is up. */
  async start(): Promise<void> {
    const t0 = performance.now();
    const root = resolve(this.opts.webroot ?? DRAWIO_ROOT);
    this.server = createServer((req, res) => {
      const path = decodeURIComponent((req.url ?? "/").split("?")[0]);
      const file = resolve(join(root, path === "/" ? "index.html" : path));
      if (!file.startsWith(root + sep) || !existsSync(file) || statSync(file).isDirectory()) {
        res.statusCode = 404;
        return res.end();
      }
      res.setHeader("content-type", MIME[extname(file)] ?? "application/octet-stream");
      createReadStream(file).pipe(res);
    });
    await new Promise<void>((ok) => this.server!.listen(this.port, "127.0.0.1", ok));
    this.port = (this.server.address() as AddressInfo).port;

    try {
      this.browser = await chromium.launch({ channel: "chrome", headless: true });
    } catch {
      this.browser = await chromium.launch({ headless: true }); // bundled chromium in ms-playwright cache
    }
    this.context = await this.browser.newContext({ viewport: { width: 1280, height: 800 } });
    // Keep it offline: anything not served by our own server is refused and recorded.
    await this.context.route("**/*", (route) => {
      const url = route.request().url();
      if (url.startsWith(`http://127.0.0.1:${this.port}/`) || url.startsWith("data:") || url.startsWith("blob:")) return route.continue();
      this.blockedRequests.push(url);
      return route.abort();
    });
    this.bridgeSource = await readFile(bridgeScriptPath, "utf8");
    this.syncSource = await readFile(syncScriptPath, "utf8");
    this.startupMs = performance.now() - t0;
  }

  /** Opens a file in its own engine page. The .drawio on disk is the source of truth. */
  async open(file: string): Promise<void> {
    if (!this.context) await this.start();
    await this.close1(file);
    const page = await this.context!.newPage();
    page.on("pageerror", (e) => console.error("[drawio pageerror]", e.message));
    await page.addInitScript({ content: CAPTURE_UI });
    await page.goto(`http://127.0.0.1:${this.port}/index.html?${URL_PARAMS}`);
    await page.waitForFunction(
      "(() => { const ui = window.__diagentUi; return !!(ui && ui.editor && ui.editor.graph && ui.getCurrentFile && ui.getCurrentFile() != null); })()",
      null, { timeout: 30000 });
    await page.addScriptTag({ content: this.bridgeSource! });
    await page.addScriptTag({ content: this.syncSource! });
    const text = await this.readDisk(file);
    await page.evaluate((x) => { (window as any).diagent.loadXml(x); (window as any).diagentSync.reset(); }, text === null || text.trim() === "" ? BLANK : text);
    this.disk.set(file, text);
    this.pages.set(file, page);
  }

  private async readDisk(file: string): Promise<string | null> {
    return readFile(file, "utf8").catch(() => null);
  }

  /** Reloads the engine page when the file on disk is not what the engine last read or wrote. Returns true when it reloaded.
   *  Throws (and keeps the engine content) when the new content is not a drawio file. */
  async reloadIfChanged(file: string): Promise<boolean> {
    const page = this.pages.get(file);
    if (!page) return false;
    const text = await this.readDisk(file);
    if (text === null || text === this.disk.get(file)) return false;
    await page.evaluate((x) => (window as any).diagentSync.load(x), text.trim() === "" ? BLANK : text);
    this.disk.set(file, text);
    this.reloaded.add(file);
    return true;
  }

  /** Diff of the engine page since the last call (null = none). Call after every mutation. */
  async takeDiff(file: string): Promise<{ diff: unknown; hash: string; reloaded: boolean; error?: string | null }> {
    const p = await this.pageFor(file);
    const r = await p.evaluate(() => (window as any).diagentSync.take());
    const reloaded = this.reloaded.delete(file);
    return { ...r, reloaded };
  }

  /** Applies a diff produced by a tab. Returns the engine's resulting diff (engine wins same-property conflicts). */
  async applyPagesDiff(file: string, diff: unknown): Promise<{ diff: unknown; hash: string; reloaded: boolean; error?: string | null }> {
    const p = await this.pageFor(file);
    const r = await p.evaluate((d) => (window as any).diagentSync.applyDiff(d), diff);
    return { ...r, reloaded: this.reloaded.delete(file) };
  }

  /** Current file content as XML plus the page hash (the tab's full resync). */
  async snapshot(file: string): Promise<{ xml: string; hash: string }> {
    const p = await this.pageFor(file);
    return p.evaluate(() => (window as any).diagentSync.snapshot());
  }

  async applyPatch(patch: Parameters<typeof Patch.parse>[0], hooks?: PatchHooks): Promise<PatchResult> {
    const parsed = Patch.safeParse(patch);
    if (!parsed.success) return { ok: false, applied: 0, issues: [], error: parsed.error.message };
    const p = await this.pageFor(parsed.data.file);
    const r: PatchResult = await p.evaluate(([ops, page]) => (window as any).diagent.applyOps(ops, page), [parsed.data.ops, parsed.data.page ?? null] as const);
    if (!r.ok) return r;
    await hooks?.afterApply?.(); // before lint, so tabs see the change without waiting for the lint
    // ok means the patch applied; lint errors are reported in issues, they do not fail it.
    return { ...r, issues: [...r.issues, ...(await this.lint(parsed.data.file, parsed.data.page))] };
  }

  /** Absolute geometry of a page as rendered by drawio (input of the L1 lint rules). */
  async measure(file: string, pageId?: string): Promise<MeasuredScene> {
    const p = await this.pageFor(file);
    return p.evaluate((id) => (window as any).diagent.measure(id), pageId ?? null);
  }

  /** L0 issues from the exported XML plus L1 issues from the measured scene (when lintScene exists). */
  async lint(file: string, pageId?: string): Promise<Issue[]> {
    const p = await this.pageFor(file);
    const xml: string = await p.evaluate(() => (window as any).diagent.exportXml());
    const issues = lint.lintXml(xml);
    if (lintScene) issues.push(...lintScene(await this.measure(file, pageId)));
    return issues;
  }

  async getSpec(file: string): Promise<DiagramSpec> {
    const p = await this.pageFor(file);
    const spec = await p.evaluate(() => (window as any).diagent.getSpec());
    return { ...spec, file };
  }

  /** PNG of the current page, rendered by the browser from the engine's SVG export. */
  async screenshot(file: string): Promise<Buffer> {
    const p = await this.pageFor(file);
    const svg: string = await p.evaluate(() => (window as any).diagent.snapshot());
    this.renderPage ??= await this.context!.newPage();
    await this.renderPage.setContent(`<!doctype html><body style="margin:0;background:#fff">${svg}</body>`);
    return this.renderPage.locator("svg").first().screenshot();
  }

  /** Writes uncompressed XML atomically (temp file, fsync, rename). Refuses to overwrite a file that changed on disk
   *  since the engine last read or wrote it: that change is reloaded (reloadIfChanged), not clobbered. */
  async save(file: string): Promise<void> {
    const p = await this.pageFor(file, false);
    if ((await this.readDisk(file)) !== this.disk.get(file)) throw new Error(`${file} changed on disk, not saved`);
    const xml: string = await p.evaluate(() => (window as any).diagent.exportXml());
    await mkdir(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    const fh = await openFile(tmp, "w");
    try {
      await fh.writeFile(xml, "utf8");
      await fh.sync();
    } finally {
      await fh.close();
    }
    try {
      await rename(tmp, file);
    } catch (e) {
      await unlink(tmp).catch(() => {});
      throw e;
    }
    this.disk.set(file, xml);
  }

  /** Runs a function in the engine page of a file (escape hatch for tests and diagnostics). */
  async evaluate<T>(file: string, fn: string): Promise<T> {
    const p = await this.pageFor(file);
    return p.evaluate(fn) as Promise<T>;
  }

  async close(): Promise<void> {
    await this.browser?.close().catch(() => {});
    const server = this.server;
    server?.closeAllConnections();
    await new Promise<void>((ok) => (server ? server.close(() => ok()) : ok()));
    this.pages.clear();
    this.disk.clear();
    this.browser = this.context = this.server = this.renderPage = undefined;
  }

  private async close1(file: string): Promise<void> {
    const old = this.pages.get(file);
    if (old) await old.close();
    this.pages.delete(file);
  }

  private async pageFor(file: string, fresh = true): Promise<Page> {
    if (!this.pages.has(file)) await this.open(file);
    else if (fresh) await this.reloadIfChanged(file).catch(() => {}); // unparseable external content: keep the engine's
    return this.pages.get(file)!;
  }
}

/** Adapter used by main.ts. Saves the file after every successful patch (file on disk is the source of truth). */
export async function createEngine(opts: EngineOptions = {}): Promise<EngineApi & { close(): Promise<void> }> {
  const engine = new Engine({ port: 0, ...opts });
  await engine.start();
  const sync: EngineSync = {
    snapshot: (file) => engine.snapshot(file),
    takeDiff: (file) => engine.takeDiff(file),
    applyDiff: (file, diff) => engine.applyPagesDiff(file, diff),
    reloadIfChanged: (file) => engine.reloadIfChanged(file),
    save: (file) => engine.save(file),
  };
  return {
    async applyPatch(p, hooks) {
      const r = await engine.applyPatch(p, hooks);
      if (r.ok) await engine.save(p.file);
      return r;
    },
    getSpec: (file) => engine.getSpec(file),
    lint: (file) => engine.lint(file),
    screenshot: (file) => engine.screenshot(file),
    sync,
    close: () => engine.close(),
  };
}
