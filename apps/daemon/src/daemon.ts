import { execFileSync } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, linkSync, mkdirSync, readFileSync, realpathSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { mkdir, rename, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { createServer as createHttp, type IncomingMessage, type Server as HttpServer, type ServerResponse } from "node:http";
import { createServer as createNet, type Server as NetServer, type Socket } from "node:net";
import { WebSocketServer } from "ws";
import { PagesPatch, Patch } from "@pairdraw/spec";
import type { EngineApi } from "./engine-api.ts";
import { historyDir, lockPath, runDir, socketPath, stateDir, tokenPath } from "./paths.ts";
import { createHistory, type Author } from "./history.ts";
import { createStateStore } from "./state.ts";
import { patchSummary } from "./activity.ts";
import { createHub } from "./sync-hub.ts";
import { templateList, templateXml } from "./templates.ts";
import { EDITOR_QUERY, handleRequest } from "../../web/src/server.ts";

export interface DaemonOptions {
  // A factory is called after the single-instance lock is taken, so a losing daemon never starts a browser.
  engine: EngineApi | (() => Promise<EngineApi>);
  home?: string;
  httpPort?: number; // 0 picks a free port
  idleMs?: number; // shutdown after this long without requests; 0 disables
  onIdle?: () => void; // called after idle shutdown completed
  agentTtlMs?: number; // an MCP session counts as connected this long after its last call (default 10 min)
  build?: string; // hash of the code this daemon runs; ping returns it so a newer MCP proxy can replace an older daemon
}

export interface Daemon {
  pid: number;
  socketPath: string;
  httpPort: number;
  token: string;
  openUrl(file: string, page?: string): string; // one-time URL that sets the session cookie and opens the editor (on a page id)
  agentOnline(): boolean;
  close(): Promise<void>;
}

type Rpc = { id?: number | string; method?: string; params?: any };

const OPEN_CODE_TTL_MS = 120_000;
const RPC_BODY_LIMIT = 8 * 1024 * 1024;

// Canonical key of a diagram file: absolute, .drawio or .dio, symlinks of the parent directory resolved.
export function canonFile(file: unknown): string {
  if (typeof file !== "string" || !file) throw new Error("file is required");
  if (!isAbsolute(file)) throw new Error(`file must be an absolute path: ${file}`);
  if (!/\.(drawio|dio)$/i.test(file)) throw new Error(`file must end in .drawio or .dio: ${file}`);
  const abs = resolve(file);
  try {
    return join(realpathSync(dirname(abs)), basename(abs));
  } catch {
    return abs; // parent directory does not exist yet
  }
}
type Session = { files: Set<string>; lastSeen: number };

// Where export writes: out (absolute, extension matching the format), or the diagram path with the format's extension.
export function exportPath(file: string, format: string, out: unknown): string {
  if (out === undefined || out === null || out === "") return file.replace(/\.(drawio|dio)$/i, `.${format}`);
  if (typeof out !== "string" || !isAbsolute(out)) throw new Error("out must be an absolute path");
  if (!out.toLowerCase().endsWith(`.${format}`)) throw new Error(`out must end in .${format}`);
  return resolve(out);
}

async function writeAtomic(path: string, data: Buffer): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, data);
  try {
    await rename(tmp, path);
  } catch (e) {
    await unlink(tmp).catch(() => {});
    throw e;
  }
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e: any) {
    return e.code === "EPERM";
  }
}

// Process start time as printed by ps (null when ps is unavailable). A reused pid has a different one.
function startTime(pid: number): string | null {
  try {
    const t = execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], {
      encoding: "utf8",
      env: { ...process.env, LC_ALL: "C" },
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return t || null;
  } catch {
    return null;
  }
}

// Lock content is "<pid> <start time>". A bare pid (older lock) is trusted while the pid is alive.
function lockHolderAlive(content: string): boolean {
  const m = /^(\d+)(?: (.+))?$/.exec(content.trim());
  if (!m) return false;
  const pid = Number.parseInt(m[1], 10);
  if (!pidAlive(pid)) return false;
  if (m[2] === undefined) return true;
  const now = startTime(pid);
  return now === null || now === m[2];
}

// Returns false when another live daemon owns the lock. Stale locks (dead pid, or live pid with another start time) are taken over
// under a mkdir mutex, so two daemons cannot both delete the lock and both believe they own it.
function acquireLock(path: string): boolean {
  const mutex = `${path}.takeover`;
  const st = startTime(process.pid);
  // The lock is written in full to a private file and then hard-linked into place, so no reader ever sees
  // an empty or partial lock (that would read as stale and get unlinked under its owner).
  const tmp = `${path}.${process.pid}`;
  writeFileSync(tmp, st ? `${process.pid} ${st}` : String(process.pid), { mode: 0o600 });
  try {
    for (let i = 0; i < 100; i++) {
      try {
        linkSync(tmp, path);
        return true;
      } catch (e: any) {
        if (e.code !== "EEXIST") throw e;
      }
      // Check a live holder without the mutex: the ps call is slow, and losers must not queue for it one by one.
      let held: string;
      try {
        held = readFileSync(path, "utf8");
      } catch {
        continue; // removed meanwhile; retry the link
      }
      if (lockHolderAlive(held)) return false;
      try {
        mkdirSync(mutex);
      } catch (e: any) {
        if (e.code !== "EEXIST") throw e;
        try {
          if (Date.now() - statSync(mutex).mtimeMs > 5000) rmdirSync(mutex); // holder crashed
        } catch {}
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
        continue;
      }
      try {
        if (lockHolderAlive(readFileSync(path, "utf8"))) return false; // re-check: another daemon may have taken over
        unlinkSync(path);
      } catch {} finally {
        rmdirSync(mutex);
      }
    }
    return false;
  } finally {
    try {
      unlinkSync(tmp);
    } catch {}
  }
}

export async function startDaemon(opts: DaemonOptions): Promise<Daemon | null> {
  const dir = runDir(opts.home);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const lock = lockPath(opts.home);
  const sock = socketPath(opts.home);
  if (!acquireLock(lock)) return null;

  let engine: EngineApi;
  try {
    engine = typeof opts.engine === "function" ? await opts.engine() : opts.engine;
  } catch (e) {
    try { unlinkSync(lock); } catch {}
    throw e;
  }

  const token = randomBytes(32).toString("hex");
  writeFileSync(tokenPath(opts.home), token, { mode: 0o600 });
  chmodSync(tokenPath(opts.home), 0o600);

  // Per-file serial queue: ops on one file run in arrival order, different files run concurrently.
  const queues = new Map<string, Promise<unknown>>();
  const serial = <T>(file: string, fn: () => Promise<T>): Promise<T> => {
    const run = (queues.get(file) ?? Promise.resolve()).then(fn, fn);
    const tail = run.catch(() => {});
    queues.set(file, tail);
    void tail.then(() => queues.get(file) === tail && queues.delete(file));
    return run;
  };

  const sessions = new Map<string, Session>();
  const sessionKey = (session: unknown) => (typeof session === "string" && session ? session : "default");
  const touch = (session: unknown, file: string) => {
    const key = sessionKey(session);
    let s = sessions.get(key);
    if (!s) sessions.set(key, (s = { files: new Set(), lastSeen: 0 }));
    s.files.add(file);
    s.lastSeen = Date.now();
    hub.touchAgent(key);
    hub.watch(file);
  };

  // Version history: one copy of the file each time it changes on disk (agent patch, saved tab edits, outside write, restore).
  const history = createHistory(historyDir(opts.home));
  const recordVersion = (file: string, meta: { author: Author; client?: string; summary: string }) => {
    try {
      const v = history.record(file, readFileSync(file, "utf8"), meta);
      if (v) hub.diagramsChanged();
      return v;
    } catch {
      return null; // no file on disk (fake engine, not created yet)
    }
  };
  const hub = createHub({
    engine, serial, agentTtlMs: opts.agentTtlMs ?? 600_000, onActivity: () => bump(), store: createStateStore(stateDir(opts.home)),
    // The content as first seen is version 1, so whatever the agent does can be undone back to it.
    onWatch: (file) => { if (history.list(file).length === 0) recordVersion(file, { author: "disk", summary: "as found on disk" }); },
    onSaved: (file, author) => { recordVersion(file, { author, summary: author === "tab" ? "edited in the editor" : "changed on disk" }); },
    // Left sidebar: files with a history that are still on disk. The first version says who made the file.
    known: () => history.files().filter((h) => existsSync(h.file)).map((h) => ({ file: h.file, created: h.first.at, by: h.first.author, changed: h.last.at })),
    templates: templateList,
    // New dialog: a bare .drawio name in an existing folder, never over an existing file.
    create: (template, folder, name) => {
      if (typeof name !== "string" || !/^[^/\\\0]{1,200}\.drawio$/.test(name) || name.startsWith(".")) throw new Error("the name must be a file name ending in .drawio");
      if (typeof folder !== "string" || !isAbsolute(folder)) throw new Error("the folder must be an absolute path");
      let dir: string;
      try {
        dir = realpathSync(folder);
        if (!statSync(dir).isDirectory()) throw new Error();
      } catch {
        throw new Error(`no such folder: ${folder}`);
      }
      const xml = templateXml(template);
      const file = join(dir, name);
      try {
        writeFileSync(file, xml, { flag: "wx" });
      } catch (e: any) {
        throw new Error(e?.code === "EEXIST" ? `${name} already exists in ${dir}` : `cannot write ${file}`);
      }
      recordVersion(file, { author: "tab", summary: "created from a template" });
      return file;
    },
  });
  const codes = new Map<string, { file: string; page?: string; exp: number }>();
  // Valid session cookies, kept as sha256 hashes in run/sessions.json (owner-only), so an open tab reconnects after a
  // daemon restart (plugin update, idle exit, crash) and can send the edits it made while offline.
  const sessionsFile = join(dir, "sessions.json");
  const sha = (v: string) => createHash("sha256").update(v).digest("hex");
  const cookies = new Set<string>();
  try {
    for (const h of JSON.parse(readFileSync(sessionsFile, "utf8"))) if (typeof h === "string" && /^[0-9a-f]{64}$/.test(h)) cookies.add(h);
  } catch {}
  const addCookie = (sid: string) => {
    cookies.add(sha(sid));
    while (cookies.size > 200) cookies.delete(cookies.values().next().value!);
    try {
      writeFileSync(`${sessionsFile}.tmp`, JSON.stringify([...cookies]), { mode: 0o600 });
      renameSync(`${sessionsFile}.tmp`, sessionsFile);
    } catch {}
  };

  let idleTimer: NodeJS.Timeout | undefined;
  let closing = false;
  const bump = () => {
    if (!opts.idleMs) return;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (hub.clients() > 0) return bump(); // an open editor keeps the daemon alive
      void close().then(() => opts.onIdle?.());
    }, opts.idleMs);
  };

  const fileOf = (params: any): string => {
    return canonFile(params?.file);
  };

  function openUrl(file: unknown, page?: string): string {
    const code = randomBytes(16).toString("hex");
    codes.set(code, { file: canonFile(file), page, exp: Date.now() + OPEN_CODE_TTL_MS });
    return `http://127.0.0.1:${httpPort}/open?code=${code}`;
  }

  async function dispatch(method: string, params: any): Promise<unknown> {
    switch (method) {
      case "ping":
        return { pid: process.pid, build: opts.build ?? null };
      case "patch": {
        const parsed = Patch.parse(params);
        const patch = { ...parsed, file: canonFile(parsed.file) };
        touch(params.session, patch.file);
        const res = await serial(patch.file, () =>
          hub.applyingPatch(patch.file, () =>
            engine.applyPatch(patch, { afterApply: () => hub.afterMutation(patch.file, { source: "agent" }) }),
          ),
        );
        if (res.ok) {
          const v = recordVersion(patch.file, { author: "agent", client: typeof params.client === "string" ? params.client : undefined, summary: patchSummary(params).summary });
          if (v) return { ...res, version: v.v };
        }
        return res;
      }
      case "pages": {
        const parsed = PagesPatch.parse(params);
        const patch = { ...parsed, file: canonFile(parsed.file) };
        touch(params.session, patch.file);
        const res = await serial(patch.file, () =>
          hub.applyingPatch(patch.file, () =>
            engine.applyPageOps(patch, { afterApply: () => hub.afterMutation(patch.file, { source: "agent" }) }),
          ),
        );
        if (res.ok) {
          const v = recordVersion(patch.file, { author: "agent", client: typeof params.client === "string" ? params.client : undefined, summary: patchSummary(params).summary });
          if (v) return { ...res, version: v.v };
        }
        return res;
      }
      case "openUrl": {
        if (typeof params?.page !== "string") return { url: openUrl(params?.file) };
        // A page id or a unique name, as patch_diagram takes it; the link carries the id.
        const file = fileOf(params);
        const spec = await serial(file, () => engine.getSpec(file));
        const byName = spec.pages.filter((p) => p.name === params.page);
        const hit = spec.pages.find((p) => p.id === params.page) ?? (byName.length === 1 ? byName[0] : undefined);
        if (!hit) throw new Error(byName.length > 1 ? `page name is not unique, use the page id: ${params.page}` : `unknown page: ${params.page}`);
        return { url: openUrl(file, hit.id) };
      }
      case "getSpec": {
        const file = fileOf(params);
        touch(params.session, file);
        return serial(file, () => engine.getSpec(file));
      }
      case "getSelection": {
        const file = fileOf(params);
        touch(params.session, file);
        const sel = hub.selection(file);
        if (sel.ids.length === 0) return { file, ...sel, cells: [] };
        // Cell details from the engine, so the agent needs no extra get_diagram call.
        const spec = await serial(file, () => engine.getSpec(file));
        const page = spec.pages.find((p) => p.id === sel.page) ?? spec.pages[0];
        const want = new Set(sel.ids);
        const cells = [...(page?.nodes ?? []).map((n) => ({ kind: "node", ...n })), ...(page?.edges ?? []).map((e) => ({ kind: "edge", ...e }))].filter((c) => want.has(c.id));
        return { file, ...sel, cells };
      }
      case "addNote": {
        const file = fileOf(params);
        touch(params.session, file);
        return hub.addNote(file, params.text, params.ids, params.level, params.request);
      }
      case "clearNotes": {
        const file = fileOf(params);
        touch(params.session, file);
        return hub.clearNotes(file);
      }
      case "screenshot": {
        const file = fileOf(params);
        touch(params.session, file);
        const page = typeof params.page === "string" ? params.page : undefined;
        const png = await serial(file, () => engine.screenshot(file, { page, labels: params.labels === true }));
        return { png: png.toString("base64") };
      }
      case "export": {
        const file = fileOf(params);
        touch(params.session, file);
        const format = params.format;
        if (format !== "svg" && format !== "png" && format !== "pdf") throw new Error('format must be "svg", "png" or "pdf"');
        const out = exportPath(file, format, params.out);
        const scale = params.scale === undefined ? 1 : Number(params.scale);
        if (!(scale >= 1 && scale <= 4)) throw new Error("scale must be between 1 and 4");
        if (params.allPages === true) {
          if (typeof params.page === "string") throw new Error("give page or allPages, not both");
          // One file per page, numbered in page order: name-1.png, name-2.png...
          const files = await serial(file, async () => {
            const done = [];
            for (const [i, pg] of (await engine.getSpec(file)).pages.entries()) {
              const data = await engine.export(file, { format, page: pg.id, scale });
              const at = out.replace(/(\.[^./\\]+)$/, `-${i + 1}$1`);
              await writeAtomic(at, data);
              done.push({ out: at, page: pg.id, name: pg.name, bytes: data.length });
            }
            return done;
          });
          return { format, files };
        }
        const page = typeof params.page === "string" ? params.page : undefined;
        const data = await serial(file, () => engine.export(file, { format, page, scale }));
        await writeAtomic(out, data);
        return { out, format, bytes: data.length };
      }
      case "getRequests": {
        const file = params.file === undefined || params.file === null ? null : fileOf(params);
        if (file) touch(params.session, file);
        else if (typeof params.session === "string") hub.touchAgent(params.session);
        return { requests: hub.takeRequests(file, params.peek === true) };
      }
      case "listVersions": {
        const file = fileOf(params);
        touch(params.session, file);
        const vs = history.list(file);
        return { file, versions: vs.slice(-50).reverse().map(({ sha, ...v }) => v), total: vs.length };
      }
      case "diffVersions": {
        const file = fileOf(params);
        touch(params.session, file);
        if (!engine.diffXml) throw new Error("version diffs need the drawio engine");
        const latest = history.latest(file);
        if (!latest) throw new Error(`no versions of ${file} yet`);
        const from = Number(params.from), to = params.to === undefined ? latest.v : Number(params.to);
        if (!Number.isInteger(from) || !Number.isInteger(to)) throw new Error("from and to must be version numbers");
        const d = await engine.diffXml(history.text(file, from), history.text(file, to));
        return { file, from, to, ...d };
      }
      case "restoreVersion": {
        const file = fileOf(params);
        touch(params.session, file);
        const v = Number(params.version);
        if (!Number.isInteger(v)) throw new Error("version must be a version number");
        const xml = history.text(file, v);
        if (!engine.sync) throw new Error("restore needs the drawio engine");
        return serial(file, async () => {
          await engine.sync!.replace(file, xml);
          await hub.afterMutation(file, { source: "agent" });
          const nv = recordVersion(file, { author: "restore", client: typeof params.client === "string" ? params.client : undefined, summary: `restored version ${v}` });
          return { ok: true, restored: v, version: nv?.v ?? history.latest(file)?.v ?? null };
        });
      }
      case "searchShapes": {
        const query = typeof params?.query === "string" ? params.query.trim() : "";
        if (!query || query.length > 200) throw new Error("query is required, at most 200 characters");
        const limit = params.limit === undefined ? 10 : Number(params.limit);
        if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error("limit must be an integer from 1 to 50");
        if (typeof params.session === "string") hub.touchAgent(params.session);
        return { results: await engine.searchShapes(query, limit) };
      }
      case "session.status": {
        const key = typeof params?.session === "string" && params.session ? params.session : "default";
        const files = [...(sessions.get(key)?.files ?? [])];
        return { session: key, files };
      }
      default:
        throw new Error(`unknown method ${method}`);
    }
  }

  const TOOLS: Record<string, string> = {
    getSpec: "get_diagram", patch: "patch_diagram", screenshot: "screenshot", getSelection: "get_selection", export: "export_diagram",
    listVersions: "list_versions", diffVersions: "diff_versions", restoreVersion: "restore_version", getRequests: "get_requests",
    addNote: "add_note", clearNotes: "clear_notes", openUrl: "open_in_editor", pages: "edit_pages",
  };

  // What the activity log records for a call. Summaries come from the request shape only: no XML, no URL, no image.
  function describe(method: string, params: any): { summary: string; ids?: unknown; changes?: unknown } {
    if (method === "patch") return patchSummary(params);
    if (method === "pages") return { summary: patchSummary(params).summary }; // its ids are page ids, not cells
    if (method === "addNote") return { summary: typeof params?.text === "string" ? params.text : "", ids: params.ids };
    if (method === "clearNotes") return { summary: "clear all notes" };
    if (method === "openUrl") return { summary: "one-time link" };
    if (method === "diffVersions") return { summary: `version ${Number(params?.from)} to ${params?.to === undefined ? "latest" : Number(params.to)}` };
    if (method === "restoreVersion") return { summary: `restore version ${Number(params?.version)}` };
    if (method === "export") return { summary: `${typeof params?.format === "string" ? params.format : "?"}${params?.allPages === true ? " of every page" : ""} to ${typeof params?.out === "string" ? basename(params.out) : "next to the file"}` };
    return { summary: "" };
  }

  async function handle(msg: Rpc): Promise<string> {
    bump();
    let finish: ((r: { ok: boolean; error?: unknown; summary?: string; ids?: unknown }) => void) | undefined;
    try {
      if (!msg || typeof msg !== "object") throw new Error("request must be a JSON object");
      if (typeof msg.method !== "string") throw new Error("method is required");
      const params = msg.params ?? {};
      const tool = TOOLS[msg.method];
      if (tool) {
        let file: string | undefined;
        try {
          file = canonFile(params.file);
        } catch {} // no file, nothing to log under; dispatch reports the error
        if (file) finish = hub.activity.begin(file, { source: "mcp", client: params.client, session: params.session, tool, ...describe(msg.method, params) });
      }
      const result: any = await dispatch(msg.method, params);
      if (msg.method === "getSpec") {
        const pages: any[] = result?.pages ?? [];
        const n = (k: string) => pages.reduce((t, p) => t + (p?.[k]?.length ?? 0), 0);
        finish?.({ ok: true, summary: `${n("nodes")} nodes, ${n("edges")} edges` });
      } else if (msg.method === "getRequests") {
        finish?.({ ok: true, summary: `${result.requests.length} request${result.requests.length === 1 ? "" : "s"}`, ids: result.requests.flatMap((r: any) => r.ids) });
      } else if (msg.method === "getSelection") {
        finish?.({ ok: true, summary: result.tabs === 0 ? "no tab open" : `${result.ids.length} selected`, ids: result.ids });
      } else if ((msg.method === "patch" || msg.method === "pages") && result?.ok === false) finish?.({ ok: false, error: result.error ?? "patch rejected" });
      else finish?.({ ok: true });
      return JSON.stringify({ id: msg.id, result });
    } catch (e: any) {
      finish?.({ ok: false, error: e });
      return JSON.stringify({ id: msg?.id, error: { message: e?.message ?? String(e) } });
    }
  }

  // Unix socket: newline-delimited JSON-RPC.
  const sockets = new Set<Socket>();
  const netServer: NetServer = createNet((c) => {
    sockets.add(c);
    c.on("close", () => sockets.delete(c));
    c.on("error", () => {});
    let buf = "";
    c.setEncoding("utf8");
    c.on("data", (chunk: string) => {
      buf += chunk;
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        if (!line.trim()) continue;
        let msg: Rpc;
        try {
          msg = JSON.parse(line);
        } catch {
          c.write(JSON.stringify({ error: { message: "invalid JSON" } }) + "\n");
          continue;
        }
        void handle(msg).then((out) => c.writable && c.write(out + "\n")).catch(() => {});
      }
    });
  });

  try {
    unlinkSync(sock); // leftover from a dead daemon; we hold the lock
  } catch {}
  const oldMask = process.umask(0o177);
  try {
    await new Promise<void>((res, rej) => {
      netServer.once("error", rej);
      netServer.listen(sock, res);
    });
  } finally {
    process.umask(oldMask);
  }
  chmodSync(sock, 0o600);

  // HTTP + WebSocket on loopback. The editor's static files are public (they hold no data); the API and every
  // WebSocket need the bearer token (non-browser clients) or the session cookie set by /open (browser tab), and a
  // same-origin Origin. The Host header must be our own address (DNS rebinding).
  let httpPort = 0;
  const tokenBuf = Buffer.from(token);
  const cookieName = () => `pairdraw_${httpPort}`; // cookies ignore ports: keep ours apart from other local servers
  const ownHost = (h: string | undefined) => h === `127.0.0.1:${httpPort}` || h === `localhost:${httpPort}`;
  const ownOrigin = (o: string) => o === `http://127.0.0.1:${httpPort}` || o === `http://localhost:${httpPort}`;
  const cookieValue = (req: IncomingMessage): string => {
    for (const part of (req.headers.cookie ?? "").split(";")) {
      const [k, ...v] = part.trim().split("=");
      if (k === cookieName()) return v.join("=");
    }
    return "";
  };
  const authorized = (req: IncomingMessage): number => {
    const origin = req.headers.origin;
    if (!ownHost(req.headers.host) || (origin !== undefined && !ownOrigin(origin))) return 403;
    const given = req.headers.authorization?.replace(/^Bearer /, "") ?? "";
    const g = Buffer.from(given);
    if (g.length === tokenBuf.length && timingSafeEqual(g, tokenBuf)) return 200;
    const cv = cookieValue(req);
    return origin !== undefined && cv !== "" && cookies.has(sha(cv)) ? 200 : 401;
  };
  const isApi = (path: string) => path === "/health" || path === "/rpc" || path === "/sync";

  function handleOpen(req: IncomingMessage, res: ServerResponse) {
    const code = new URL(req.url ?? "/", "http://x").searchParams.get("code") ?? "";
    const entry = codes.get(code);
    codes.delete(code); // one use, valid or expired
    if (!entry || entry.exp < Date.now()) {
      res.writeHead(403, { "content-type": "text/plain" }).end("This open link was already used or has expired. Ask for a new one.");
      return;
    }
    const sid = randomBytes(24).toString("hex");
    addCookie(sid);
    res.writeHead(302, {
      "set-cookie": `${cookieName()}=${sid}; HttpOnly; SameSite=Strict; Path=/`,
      location: `/index.html?${EDITOR_QUERY}&file=${encodeURIComponent(entry.file)}${entry.page ? `&page-id=${encodeURIComponent(entry.page)}` : ""}`,
      "cache-control": "no-store",
    });
    res.end();
  }

  const httpServer: HttpServer = createHttp((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    if (!ownHost(req.headers.host)) {
      res.writeHead(403).end();
      return;
    }
    if (path === "/open" && req.method === "GET") return handleOpen(req, res);
    if (!isApi(path)) {
      bump();
      void handleRequest(req, res);
      return;
    }
    const status = authorized(req);
    if (status !== 200) {
      res.writeHead(status).end();
      return;
    }
    bump();
    if (req.method === "GET" && path === "/health") {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ pid: process.pid }));
      return;
    }
    if (req.method === "POST" && path === "/rpc") {
      let body = "";
      let size = 0;
      req.setEncoding("utf8");
      req.on("data", (c: string) => {
        size += c.length;
        if (size > RPC_BODY_LIMIT) {
          res.writeHead(413).end();
          req.destroy();
        } else body += c;
      });
      req.on("end", () => {
        if (size > RPC_BODY_LIMIT) return;
        let msg: Rpc;
        try {
          msg = JSON.parse(body);
        } catch {
          res.writeHead(400).end();
          return;
        }
        void handle(msg)
          .then((out) => res.writeHead(200, { "content-type": "application/json" }).end(out))
          .catch(() => res.writeHead(500).end());
      });
      return;
    }
    res.writeHead(404).end();
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: RPC_BODY_LIMIT });
  httpServer.on("upgrade", (req, socket, head) => {
    const reject = (status: number) => {
      socket.write(`HTTP/1.1 ${status} ${status === 401 ? "Unauthorized" : status === 403 ? "Forbidden" : "Bad Request"}\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    };
    const url = new URL(req.url ?? "/", "http://x");
    const status = authorized(req);
    if (status !== 200) return reject(status);
    let file: string | undefined;
    if (url.pathname === "/sync") {
      try {
        if (!hub.enabled) throw new Error("no sync");
        file = canonFile(url.searchParams.get("file"));
      } catch {
        return reject(400);
      }
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      if (file !== undefined) return hub.attach(ws, file);
      ws.on("message", (data) => {
        let msg: Rpc;
        try {
          msg = JSON.parse(data.toString());
        } catch {
          return;
        }
        void handle(msg).then((out) => ws.send(out)).catch(() => {});
      });
    });
  });
  await new Promise<void>((res, rej) => {
    httpServer.once("error", rej);
    httpServer.listen(opts.httpPort ?? 4806, "127.0.0.1", res);
  }).catch(async (e) => {
    netServer.close();
    hub.close();
    await engine.close?.().catch(() => {});
    for (const f of [sock, lock]) try { unlinkSync(f); } catch {}
    throw e;
  });
  httpPort = (httpServer.address() as { port: number }).port;

  async function close(): Promise<void> {
    if (closing) return;
    closing = true;
    clearTimeout(idleTimer);
    for (const c of sockets) c.destroy();
    hub.close();
    for (const ws of wss.clients) ws.terminate();
    httpServer.closeAllConnections();
    await Promise.all([
      new Promise((r) => netServer.close(r)),
      new Promise((r) => httpServer.close(r)),
    ]);
    await engine.close?.().catch(() => {});
    for (const f of [sock, lock]) try { unlinkSync(f); } catch {}
  }

  bump();
  return {
    pid: process.pid,
    socketPath: sock,
    httpPort,
    token,
    openUrl,
    agentOnline: hub.agentOnline,
    close,
  };
}
