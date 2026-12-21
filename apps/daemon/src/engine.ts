import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readFile, open as openFile, rename, mkdir, unlink } from "node:fs/promises";
import { existsSync, statSync, createReadStream } from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { Patch, PagesPatch, type DiagramSpec, type PagesResult, type PatchResult } from "@pairdraw/spec";
import type { EngineApi, EngineSync, PatchHooks } from "./engine-api.ts";
import { assetPath, getWebapp } from "../../web/src/assets.ts";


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
            return f.call(this, (ui) => { window.__pairdrawUi = ui; if (cb) cb(ui); }, cu);
          };
        },
      });
    },
  });
})();`;

// Draws each cell's id on the rendered SVG (top left of a node, middle of an edge), so a model reading the image can
// name the exact cell. Runs in the render page only; the diagram is not changed. Written as a string (see CAPTURE_UI).
const LABEL_IDS = `((edges) => {
  const svg = document.querySelector("svg");
  const NS = "http://www.w3.org/2000/svg";
  const layer = document.createElementNS(NS, "g");
  svg.appendChild(layer); // attached first: text length is only measured on rendered text
  const seen = new Set();
  for (const g of svg.querySelectorAll("g[data-cell-id]")) {
    const id = g.getAttribute("data-cell-id");
    if (id === "0" || id === "1" || seen.has(id)) continue;
    const shape = g.firstElementChild;
    if (!shape || shape.getAttribute("data-cell-id")) continue; // a layer or group wrapper: its children get labels
    let b;
    try { b = shape.getBBox(); } catch { continue; }
    if (!b || (b.width === 0 && b.height === 0)) continue;
    seen.add(id);
    const edge = edges.includes(id);
    const x = edge ? b.x + b.width / 2 : b.x, y = edge ? b.y + b.height / 2 : b.y;
    const t = document.createElementNS(NS, "text");
    t.setAttribute("x", String(x + 3)); t.setAttribute("y", String(y + 11));
    t.setAttribute("font-family", "Menlo, monospace"); t.setAttribute("font-size", "10"); t.setAttribute("fill", "#ffffff");
    t.textContent = id;
    layer.appendChild(t);
    const w = t.getComputedTextLength() + 6;
    const r = document.createElementNS(NS, "rect");
    r.setAttribute("x", String(x)); r.setAttribute("y", String(y)); r.setAttribute("width", String(w)); r.setAttribute("height", "14");
    r.setAttribute("rx", "2"); r.setAttribute("fill", edge ? "#7a3cff" : "#d1495b"); r.setAttribute("fill-opacity", "0.9");
    layer.insertBefore(r, t);
  }
  return seen.size;
})`;

export interface EngineOptions {
  port?: number; // default 4801; 0 picks a free port
  webroot?: string;
}

export class Engine {
  private server?: Server;
  private browser?: Browser;
  private context?: BrowserContext;
  private pages = new Map<string, Page>();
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
    const root = resolve(this.opts.webroot ?? getWebapp());
    // Own Host only (DNS rebinding), GET/HEAD only, files under the webapp root only.
    this.server = createServer((req, res) => {
      const host = req.headers.host;
      if (host !== `127.0.0.1:${this.port}` && host !== `localhost:${this.port}`) {
        res.statusCode = 403;
        return res.end();
      }
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.statusCode = 405;
        return res.end();
      }
      let path: string;
      try {
        path = decodeURIComponent((req.url ?? "/").split("?")[0]);
      } catch {
        res.statusCode = 400;
        return res.end();
      }
      const file = resolve(join(root, path === "/" ? "index.html" : path));
      if (!file.startsWith(root + sep) || !existsSync(file) || statSync(file).isDirectory()) {
        res.statusCode = 404;
        return res.end();
      }
      res.setHeader("content-type", MIME[extname(file)] ?? "application/octet-stream");
      if (req.method === "HEAD") return res.end();
      createReadStream(file).on("error", () => res.destroy()).pipe(res);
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
    this.bridgeSource = await readFile(assetPath.bridge, "utf8");
    this.syncSource = await readFile(assetPath.engineSync, "utf8");
    this.startupMs = performance.now() - t0;
  }

  // A drawio page with the bridge and the sync script loaded, no file yet.
  private async enginePage(): Promise<Page> {
    if (!this.context) await this.start();
    const page = await this.context!.newPage();
    try {
      page.on("pageerror", (e) => console.error("[drawio pageerror]", e.message));
      await page.addInitScript({ content: CAPTURE_UI });
      await page.goto(`http://127.0.0.1:${this.port}/index.html?${URL_PARAMS}`);
      await page.waitForFunction(
        "(() => { const ui = window.__pairdrawUi; return !!(ui && ui.editor && ui.editor.graph && ui.getCurrentFile && ui.getCurrentFile() != null); })()",
        null, { timeout: 30000 });
      await page.addScriptTag({ content: this.bridgeSource! });
      await page.addScriptTag({ content: this.syncSource! });
      return page;
    } catch (e) {
      await page.close().catch(() => {});
      throw e;
    }
  }

  // A page of its own for work tied to no file (shape search, version diffs).
  private scratchPage?: Promise<Page>;
  private scratch(): Promise<Page> {
    this.scratchPage ??= this.enginePage().catch((e) => {
      this.scratchPage = undefined;
      throw e;
    });
    return this.scratchPage;
  }

  /** drawio's built-in shape search. */
  async searchShapes(query: string, limit: number): Promise<{ title: string; style: Record<string, string>; w: number; h: number }[]> {
    return (await this.scratch()).evaluate(([q, n]) => (window as any).pairdraw.searchShapes(q, n), [query, limit] as const);
  }

  /** Semantic diff of two drawio file texts (see bridge diffXml). */
  async diffXml(a: string, b: string): Promise<{ pages: unknown[]; summary: string }> {
    return (await this.scratch()).evaluate(([x, y]) => (window as any).pairdraw.diffXml(x, y), [a, b] as const);
  }

  /** Replaces the whole content of a file (restore of a version): engine page, then disk. The tabs get a full resync. */
  async replace(file: string, xml: string): Promise<void> {
    const p = await this.pageFor(file);
    await p.evaluate((x) => (window as any).pairdrawSync.load(x), xml);
    this.reloaded.add(file);
    await this.save(file);
  }

  /** Opens a file in its own engine page. The .drawio on disk is the source of truth. */
  async open(file: string): Promise<void> {
    await this.close1(file);
    const page = await this.enginePage();
    try {
      const text = await this.readDisk(file);
      await page.evaluate((x) => { (window as any).pairdraw.loadXml(x); (window as any).pairdrawSync.reset(); }, text === null || text.trim() === "" ? BLANK : text);
      this.disk.set(file, text);
      this.pages.set(file, page);
    } catch (e) {
      await page.close().catch(() => {});
      throw e;
    }
  }

  private async readDisk(file: string): Promise<string | null> {
    return readFile(file, "utf8").catch(() => null);
  }

  /** Reloads the engine page when the file on disk is not what the engine last read or wrote. Returns true when it reloaded,
   *  "merged" when unsaved engine changes were kept and the disk change patched in (the result still needs a save).
   *  Throws (and keeps the engine content) when the new content is not a drawio file. */
  async reloadIfChanged(file: string): Promise<boolean | "merged"> {
    const page = this.pages.get(file);
    if (!page) return false;
    const text = await this.readDisk(file);
    if (text === null || text === this.disk.get(file)) return false;
    const base = this.disk.get(file) ?? null;
    const r = await page.evaluate(([x, b]) => (window as any).pairdrawSync.load(x, b), [text.trim() === "" ? BLANK : text, base && base.trim() !== "" ? base : null] as const);
    this.disk.set(file, text);
    if (r.merged) return "merged"; // the tabs get the merge as an ordinary diff
    this.reloaded.add(file);
    return true;
  }

  /** Diff of the engine page since the last call (null = none). Call after every mutation. */
  async takeDiff(file: string): Promise<{ diff: unknown; hash: string; reloaded: boolean; error?: string | null }> {
    const p = await this.pageFor(file);
    const r = await p.evaluate(() => (window as any).pairdrawSync.take());
    const reloaded = this.reloaded.delete(file);
    return { ...r, reloaded };
  }

  /** Applies a diff produced by a tab. Returns the engine's resulting diff (engine wins same-property conflicts). */
  async applyPagesDiff(file: string, diff: unknown): Promise<{ diff: unknown; hash: string; reloaded: boolean; error?: string | null }> {
    const p = await this.pageFor(file);
    const r = await p.evaluate((d) => (window as any).pairdrawSync.applyDiff(d), diff);
    return { ...r, reloaded: this.reloaded.delete(file) };
  }

  /** Current file content as XML plus the page hash (the tab's full resync). */
  async snapshot(file: string): Promise<{ xml: string; hash: string }> {
    const p = await this.pageFor(file);
    return p.evaluate(() => (window as any).pairdrawSync.snapshot());
  }

  async applyPatch(patch: Parameters<typeof Patch.parse>[0], hooks?: PatchHooks): Promise<PatchResult> {
    const parsed = Patch.safeParse(patch);
    if (!parsed.success) return { ok: false, applied: 0, issues: [], error: parsed.error.message };
    const p = await this.pageFor(parsed.data.file);
    const r: PatchResult = await p.evaluate(([ops, page]) => (window as any).pairdraw.applyOps(ops, page), [parsed.data.ops, parsed.data.page ?? null] as const);
    if (!r.ok) return r;
    await hooks?.afterApply?.();
    return r;
  }

  async applyPageOps(patch: Parameters<typeof PagesPatch.parse>[0], hooks?: PatchHooks): Promise<PagesResult> {
    const parsed = PagesPatch.safeParse(patch);
    if (!parsed.success) return { ok: false, applied: 0, pages: [], error: parsed.error.message };
    const p = await this.pageFor(parsed.data.file);
    const r: PagesResult = await p.evaluate((ops) => (window as any).pairdraw.applyPageOps(ops), parsed.data.ops);
    if (!r.ok) return r;
    await hooks?.afterApply?.();
    return r;
  }


  async getSpec(file: string): Promise<DiagramSpec> {
    const p = await this.pageFor(file);
    const spec = await p.evaluate(() => (window as any).pairdraw.getSpec());
    return { ...spec, file };
  }

  /** PNG of a page (default: the first), rendered by the browser from the engine's SVG export. */
  async screenshot(file: string, opts: { page?: string; labels?: boolean } = {}): Promise<Buffer> {
    return (await this.export(file, { format: "png", page: opts.page, labels: opts.labels })) as Buffer;
  }

  /** SVG (with the file embedded, editable in drawio), PNG or PDF of one page. */
  async export(file: string, opts: { format: "svg" | "png" | "pdf"; page?: string; scale?: number; labels?: boolean }): Promise<Buffer> {
    const p = await this.pageFor(file);
    const svg: string = await p.evaluate(([page, embed]) => (window as any).pairdraw.snapshot(page, embed), [opts.page ?? null, opts.format === "svg"] as const);
    let edges: string[] = [];
    if (opts.labels) {
      const spec = await this.getSpec(file);
      edges = (opts.page ? (spec.pages.find((x) => x.id === opts.page) ?? spec.pages.find((x) => x.name === opts.page)) : spec.pages[0])?.edges.map((e) => e.id) ?? [];
    }
    if (opts.format === "svg") return Buffer.from(svg, "utf8");
    // One render page per call: a shared page would let concurrent screenshots overwrite each other.
    const scale = opts.scale ?? 1;
    const ctx = scale === 1 ? this.context! : await this.browser!.newContext({ deviceScaleFactor: scale });
    const page = await ctx.newPage();
    try {
      await page.setContent(`<!doctype html><html><head><style>@page{margin:0}html,body{margin:0;background:#fff}svg{display:block}</style></head><body>${svg}</body></html>`);
      if (opts.labels) await page.evaluate(`(${LABEL_IDS})(${JSON.stringify(edges)})`);
      const el = page.locator("svg").first();
      if (opts.format === "png") return await el.screenshot();
      const box = (await el.boundingBox())!;
      return await page.pdf({ width: `${Math.ceil(box.width)}px`, height: `${Math.ceil(box.height)}px`, printBackground: true, pageRanges: "1" });
    } finally {
      await page.close().catch(() => {});
      if (ctx !== this.context) await ctx.close().catch(() => {});
    }
  }

  /** Writes uncompressed XML atomically (temp file, fsync, rename). Refuses to overwrite a file that changed on disk
   *  since the engine last read or wrote it: that change is reloaded (reloadIfChanged), not clobbered. */
  async save(file: string): Promise<void> {
    const p = await this.pageFor(file, false);
    if ((await this.readDisk(file)) !== this.disk.get(file)) throw new Error(`${file} changed on disk, not saved`);
    const xml: string = await p.evaluate(() => (window as any).pairdraw.exportXml());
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
    this.scratchPage = undefined;
    this.browser = this.context = this.server = undefined;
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
  try {
    await engine.start();
  } catch (err) {
    await engine.close(); // Chrome may already be up
    throw err;
  }
  const sync: EngineSync = {
    snapshot: (file) => engine.snapshot(file),
    takeDiff: (file) => engine.takeDiff(file),
    applyDiff: (file, diff) => engine.applyPagesDiff(file, diff),
    reloadIfChanged: (file) => engine.reloadIfChanged(file),
    save: (file) => engine.save(file),
    replace: (file, xml) => engine.replace(file, xml),
  };
  return {
    async applyPatch(p, hooks) {
      const r = await engine.applyPatch(p, hooks);
      if (r.ok) await engine.save(p.file);
      return r;
    },
    async applyPageOps(p, hooks) {
      const r = await engine.applyPageOps(p, hooks);
      if (r.ok) await engine.save(p.file);
      return r;
    },
    getSpec: (file) => engine.getSpec(file),
    screenshot: (file, opts) => engine.screenshot(file, opts),
    export: (file, opts) => engine.export(file, opts),
    searchShapes: (query, limit) => engine.searchShapes(query, limit),
    diffXml: (a, b) => engine.diffXml(a, b),
    sync,
    close: () => engine.close(),
  };
}
