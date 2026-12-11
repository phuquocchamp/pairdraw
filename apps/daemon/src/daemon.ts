import { execFileSync } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, linkSync, mkdirSync, readFileSync, rmdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer as createHttp, type IncomingMessage, type Server as HttpServer } from "node:http";
import { createServer as createNet, type Server as NetServer, type Socket } from "node:net";
import { WebSocketServer } from "ws";
import { Patch, type Issue } from "@diagent/spec";
import type { EngineApi } from "./engine-api.ts";
import { lockPath, runDir, socketPath, tokenPath } from "./paths.ts";

export interface DaemonOptions {
  engine: EngineApi;
  home?: string;
  httpPort?: number; // 0 picks a free port
  idleMs?: number; // shutdown after this long without requests; 0 disables
  onIdle?: () => void; // called after idle shutdown completed
}

export interface Daemon {
  pid: number;
  socketPath: string;
  httpPort: number;
  token: string;
  close(): Promise<void>;
}

type Rpc = { id?: number | string; method?: string; params?: any };
type Session = { files: Set<string> };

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
  const { engine } = opts;
  const dir = runDir(opts.home);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const lock = lockPath(opts.home);
  const sock = socketPath(opts.home);
  if (!acquireLock(lock)) return null;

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
  const latestIssues = new Map<string, Issue[]>(); // by file
  const touch = (session: unknown, file: string) => {
    const key = typeof session === "string" && session ? session : "default";
    let s = sessions.get(key);
    if (!s) sessions.set(key, (s = { files: new Set() }));
    s.files.add(file);
  };

  let idleTimer: NodeJS.Timeout | undefined;
  let closing = false;
  const bump = () => {
    if (!opts.idleMs) return;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      void close().then(() => opts.onIdle?.());
    }, opts.idleMs);
  };

  const fileOf = (params: any): string => {
    if (typeof params?.file !== "string" || !params.file) throw new Error("params.file is required");
    return params.file;
  };

  async function dispatch(method: string, params: any): Promise<unknown> {
    switch (method) {
      case "ping":
        return { pid: process.pid };
      case "patch": {
        const patch = Patch.parse(params);
        touch(params.session, patch.file);
        const res = await serial(patch.file, () => engine.applyPatch(patch));
        latestIssues.set(patch.file, res.issues);
        return res;
      }
      case "getSpec": {
        const file = fileOf(params);
        touch(params.session, file);
        return serial(file, () => engine.getSpec(file));
      }
      case "lint": {
        const file = fileOf(params);
        touch(params.session, file);
        const issues = await serial(file, () => engine.lint(file));
        latestIssues.set(file, issues);
        return issues;
      }
      case "screenshot": {
        const file = fileOf(params);
        touch(params.session, file);
        const png = await serial(file, () => engine.screenshot(file));
        return { png: png.toString("base64") };
      }
      case "session.status": {
        const key = typeof params?.session === "string" && params.session ? params.session : "default";
        const files = [...(sessions.get(key)?.files ?? [])];
        const issues = files.flatMap((f) => latestIssues.get(f) ?? []);
        return { session: key, files, issues, errors: issues.filter((i) => i.severity === "error").length };
      }
      default:
        throw new Error(`unknown method ${method}`);
    }
  }

  async function handle(msg: Rpc): Promise<string> {
    bump();
    try {
      if (typeof msg.method !== "string") throw new Error("method is required");
      return JSON.stringify({ id: msg.id, result: await dispatch(msg.method, msg.params ?? {}) });
    } catch (e: any) {
      return JSON.stringify({ id: msg.id, error: { message: e?.message ?? String(e) } });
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
        void handle(msg).then((out) => c.writable && c.write(out + "\n"));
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

  // HTTP + WebSocket on loopback: bearer token plus Origin check.
  let httpPort = 0;
  const tokenBuf = Buffer.from(token);
  const authorized = (req: IncomingMessage): number => {
    const origin = req.headers.origin;
    if (origin !== undefined && origin !== `http://127.0.0.1:${httpPort}` && origin !== `http://localhost:${httpPort}`) return 403;
    const url = new URL(req.url ?? "/", "http://x");
    const given = req.headers.authorization?.replace(/^Bearer /, "") ?? url.searchParams.get("token") ?? "";
    const g = Buffer.from(given);
    return g.length === tokenBuf.length && timingSafeEqual(g, tokenBuf) ? 200 : 401;
  };
  const httpServer: HttpServer = createHttp((req, res) => {
    const status = authorized(req);
    if (status !== 200) {
      res.writeHead(status).end();
      return;
    }
    bump();
    if (req.method === "GET" && req.url?.startsWith("/health")) {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ pid: process.pid }));
      return;
    }
    if (req.method === "POST" && req.url?.startsWith("/rpc")) {
      let body = "";
      req.setEncoding("utf8");
      req.on("data", (c: string) => (body += c));
      req.on("end", () => {
        let msg: Rpc;
        try {
          msg = JSON.parse(body);
        } catch {
          res.writeHead(400).end();
          return;
        }
        void handle(msg).then((out) => res.writeHead(200, { "content-type": "application/json" }).end(out));
      });
      return;
    }
    res.writeHead(404).end();
  });
  const wss = new WebSocketServer({ noServer: true });
  httpServer.on("upgrade", (req, socket, head) => {
    const status = authorized(req);
    if (status !== 200) {
      socket.write(`HTTP/1.1 ${status} ${status === 401 ? "Unauthorized" : "Forbidden"}\r\nConnection: close\r\n\r\n`);
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.on("message", (data) => {
        let msg: Rpc;
        try {
          msg = JSON.parse(data.toString());
        } catch {
          return;
        }
        void handle(msg).then((out) => ws.send(out));
      });
    });
  });
  await new Promise<void>((res, rej) => {
    httpServer.once("error", rej);
    httpServer.listen(opts.httpPort ?? 4806, "127.0.0.1", res);
  }).catch(async (e) => {
    netServer.close();
    for (const f of [sock, lock]) try { unlinkSync(f); } catch {}
    throw e;
  });
  httpPort = (httpServer.address() as { port: number }).port;

  async function close(): Promise<void> {
    if (closing) return;
    closing = true;
    clearTimeout(idleTimer);
    for (const c of sockets) c.destroy();
    for (const ws of wss.clients) ws.terminate();
    httpServer.closeAllConnections();
    await Promise.all([
      new Promise((r) => netServer.close(r)),
      new Promise((r) => httpServer.close(r)),
    ]);
    for (const f of [sock, lock]) try { unlinkSync(f); } catch {}
  }

  bump();
  return { pid: process.pid, socketPath: sock, httpPort, token, close };
}
