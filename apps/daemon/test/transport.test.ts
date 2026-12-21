import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import type { DiagramSpec, Patch, PatchResult } from "@pairdraw/spec";
import { startDaemon, type Daemon } from "../src/daemon.ts";
import { FakeEngine, type EngineApi } from "../src/engine-api.ts";
import { tempHome } from "./helpers.ts";

const open: Daemon[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((d) => d.close()));
});
async function start(engine: EngineApi = new FakeEngine(), extra: object = {}) {
  const home = tempHome();
  const d = await startDaemon({ engine, home, httpPort: 0, ...extra });
  if (!d) throw new Error("daemon did not start");
  open.push(d);
  return { d, home };
}

// Minimal newline-JSON-RPC client over the Unix socket.
async function rpcClient(path: string) {
  const s = connect(path);
  await new Promise((res, rej) => {
    s.once("connect", res);
    s.once("error", rej);
  });
  let buf = "";
  const waiting = new Map<number, (m: any) => void>();
  s.setEncoding("utf8").on("data", (c: string) => {
    buf += c;
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const m = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      waiting.get(m.id)?.(m);
    }
  });
  let n = 0;
  return {
    call: (method: string, params: object = {}) =>
      new Promise<any>((res) => {
        const id = ++n;
        waiting.set(id, res);
        s.write(JSON.stringify({ id, method, params }) + "\n");
      }),
    close: () => s.destroy(),
  };
}

const patch = (file: string, ...ids: string[]): Patch => ({
  file,
  ops: ids.map((id) => ({ op: "addNode" as const, id, label: id, shape: "rect" as const })),
});

describe("files and modes", () => {
  it("socket and token are 0600", async () => {
    const { d, home } = await start();
    expect(statSync(d.socketPath).mode & 0o777).toBe(0o600);
    expect(statSync(join(home, "run", "token")).mode & 0o777).toBe(0o600);
    expect(readFileSync(join(home, "run", "token"), "utf8")).toBe(d.token);
  });

  it("a second daemon on the same home does not start", async () => {
    const { home } = await start();
    expect(await startDaemon({ engine: new FakeEngine(), home, httpPort: 0 })).toBeNull();
  });
});

describe("stale lock recovery", () => {
  it("restarts after kill -9 of the daemon process", async () => {
    const home = tempHome();
    const main = join(import.meta.dirname, "../src/main.ts");
    const env = { ...process.env, PAIRDRAW_HOME: home, PAIRDRAW_FAKE_ENGINE: "1", PAIRDRAW_PORT: "0" };
    const launch = () => spawn(process.execPath, [main], { env, stdio: "ignore" });
    const waitSock = async () => {
      for (let i = 0; i < 200; i++) {
        if (existsSync(join(home, "run", "daemon.sock"))) {
          try {
            const c = await rpcClient(join(home, "run", "daemon.sock"));
            const r = await c.call("ping");
            c.close();
            return r.result.pid as number;
          } catch {}
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error("daemon never came up");
    };
    const a = launch();
    const pidA = await waitSock();
    expect(pidA).toBe(a.pid);
    a.kill("SIGKILL");
    await new Promise((r) => a.once("exit", r));
    expect(existsSync(join(home, "run", "daemon.lock"))).toBe(true); // stale lock left behind
    const b = launch();
    try {
      const pidB = await waitSock();
      expect(pidB).toBe(b.pid);
      expect(pidB).not.toBe(pidA);
    } finally {
      b.kill("SIGTERM");
      await new Promise((r) => b.once("exit", r));
    }
  });
});

describe("reused pid", () => {
  it("takes over a lock naming a live unrelated process with another start time", async () => {
    const root = "/private/tmp/claude-1574288596/s/612464129103/scratchpad/f5";
    mkdirSync(root, { recursive: true });
    const home = mkdtempSync(join(root, "h"));
    mkdirSync(join(home, "run"), { recursive: true });
    const lock = join(home, "run", "daemon.lock");
    writeFileSync(lock, `${process.pid} Thu Jan  1 00:00:00 1970`);
    const d = await startDaemon({ engine: new FakeEngine(), home, httpPort: 0 });
    expect(d).not.toBeNull();
    open.push(d!);
    expect(readFileSync(lock, "utf8")).toMatch(new RegExp(`^${process.pid} .+`));
    // the new lock is honoured: a second daemon does not start
    expect(await startDaemon({ engine: new FakeEngine(), home, httpPort: 0 })).toBeNull();
  });
});

describe("simultaneous start on a stale lock", () => {
  it("exactly one of six daemons survives", async () => {
    const home = tempHome();
    mkdirSync(join(home, "run"), { recursive: true });
    const dead = spawn(process.execPath, ["-e", "0"], { stdio: "ignore" });
    await new Promise((r) => dead.once("exit", r));
    writeFileSync(join(home, "run", "daemon.lock"), String(dead.pid));
    const main = join(import.meta.dirname, "../src/main.ts");
    const env = { ...process.env, PAIRDRAW_HOME: home, PAIRDRAW_FAKE_ENGINE: "1", PAIRDRAW_PORT: "0" };
    const kids = Array.from({ length: 6 }, () => spawn(process.execPath, [main], { env, stdio: "ignore" }));
    const alive = () => kids.filter((k) => k.exitCode === null && k.signalCode === null);
    try {
      // Wait for the losers to exit instead of a fixed sleep: on a loaded machine a cold start alone can exceed
      // 1.5 s, and a daemon still booting is not a survivor. Two owners never exit, so they still fail here.
      for (const end = Date.now() + 10_000; alive().length > 1 && Date.now() < end; ) await new Promise((r) => setTimeout(r, 50));
      expect(alive()).toHaveLength(1);
    } finally {
      for (const k of kids) k.kill("SIGTERM");
      await Promise.all(kids.map((k) => (k.exitCode === null ? new Promise((r) => k.once("exit", r)) : null)));
    }
  }, 20_000);
});

describe("per-file serial queue", () => {
  it("same file applies in order, different files overlap", async () => {
    const log: string[] = [];
    let active = 0;
    let maxActive = 0;
    const engine = new FakeEngine();
    const slow: EngineApi = {
      applyPatch: async (p: Patch): Promise<PatchResult> => {
        const id = (p.ops[0] as any).id as string;
        log.push(`start ${p.file}:${id}`);
        active++;
        maxActive = Math.max(maxActive, active);
        // Earlier patches sleep longer, so only a queue keeps them in order.
        await new Promise((r) => setTimeout(r, id === "n1" ? 60 : id === "n2" ? 30 : 5));
        active--;
        log.push(`end ${p.file}:${id}`);
        return engine.applyPatch(p);
      },
      applyPageOps: (p) => engine.applyPageOps(p),
      getSpec: (f: string): Promise<DiagramSpec> => engine.getSpec(f),
      screenshot: (f: string) => engine.screenshot(f),
      export: (f: string, o: { format: "svg" | "png" | "pdf" }) => engine.export(f, o),
      searchShapes: (q: string, n: number) => engine.searchShapes(q, n),
    };
    const { d } = await start(slow);
    const c = await rpcClient(d.socketPath);
    await Promise.all([
      c.call("patch", patch("/a.drawio", "n1")),
      c.call("patch", patch("/a.drawio", "n2")),
      c.call("patch", patch("/a.drawio", "n3")),
      c.call("patch", patch("/b.drawio", "m1")),
    ]);
    const a = log.filter((l) => l.includes("/a.drawio"));
    expect(a).toEqual([
      "start /a.drawio:n1", "end /a.drawio:n1",
      "start /a.drawio:n2", "end /a.drawio:n2",
      "start /a.drawio:n3", "end /a.drawio:n3",
    ]);
    expect(maxActive).toBeGreaterThan(1); // file b ran concurrently with file a
    const spec = (await c.call("getSpec", { file: "/a.drawio" })).result as DiagramSpec;
    expect(spec.pages[0].nodes.map((n) => n.id)).toEqual(["n1", "n2", "n3"]);
    c.close();
  });
});

describe("session.status", () => {
  it("reports touched files per session", async () => {
    const { d } = await start();
    const c = await rpcClient(d.socketPath);
    await c.call("patch", { ...patch("/s1.drawio", "a"), session: "S1" });
    await c.call("patch", { ...patch("/s2.drawio", "x"), session: "S1" });
    await c.call("patch", { ...patch("/other.drawio", "z"), session: "S2" });
    const s1 = (await c.call("session.status", { session: "S1" })).result;
    expect(s1.files.sort()).toEqual(["/s1.drawio", "/s2.drawio"]);
    expect(s1).not.toHaveProperty("issues");
    const s2 = (await c.call("session.status", { session: "S2" })).result;
    expect(s2).toMatchObject({ files: ["/other.drawio"] });
    c.close();
  });

  it("rejects invalid patches", async () => {
    const { d } = await start();
    const c = await rpcClient(d.socketPath);
    const r = await c.call("patch", { file: "/a.drawio", ops: [] });
    expect(r.error.message).toMatch(/too_small|ops|>=1|at least/i);
    c.close();
  });
});

describe("HTTP and WebSocket", () => {
  const url = (d: Daemon, p = "/health") => `http://127.0.0.1:${d.httpPort}${p}`;

  it("no token -> 401", async () => {
    const { d } = await start();
    expect((await fetch(url(d))).status).toBe(401);
    expect((await fetch(url(d), { headers: { authorization: "Bearer wrong" } })).status).toBe(401);
  });

  it("foreign Origin -> 403, even with a valid token", async () => {
    const { d } = await start();
    const r = await fetch(url(d), { headers: { authorization: `Bearer ${d.token}`, origin: "http://evil.example" } });
    expect(r.status).toBe(403);
  });

  it("valid token and own Origin -> 200, rpc works", async () => {
    const { d } = await start();
    const h = { authorization: `Bearer ${d.token}`, origin: `http://127.0.0.1:${d.httpPort}` };
    expect((await fetch(url(d), { headers: h })).status).toBe(200);
    const r = await fetch(url(d, "/rpc"), { method: "POST", headers: h, body: JSON.stringify({ id: 1, method: "ping" }) });
    expect((await r.json()).result.pid).toBe(process.pid);
  });

  it("WebSocket: rejected without token or with foreign Origin, works otherwise", async () => {
    const { d } = await start();
    const ws = (q: string, origin?: string, auth = false) =>
      new Promise<number | "open">((res) => {
        const headers = auth ? { authorization: `Bearer ${d.token}` } : {};
        const w = new WebSocket(`ws://127.0.0.1:${d.httpPort}/${q}`, { ...(origin ? { origin } : {}), headers });
        w.on("unexpected-response", (_rq, rs) => res(rs.statusCode ?? 0));
        w.on("open", () => {
          w.once("message", (m) => {
            expect(JSON.parse(m.toString()).result.pid).toBe(process.pid);
            w.close();
            res("open");
          });
          w.send(JSON.stringify({ id: 1, method: "ping" }));
        });
        w.on("error", () => {});
      });
    expect(await ws("")).toBe(401);
    expect(await ws("", "http://evil.example", true)).toBe(403);
    expect(await ws("", `http://127.0.0.1:${d.httpPort}`, true)).toBe("open");
  });

  it("the token in the query string is refused (HTTP and WebSocket)", async () => {
    const { d } = await start();
    const own = `http://127.0.0.1:${d.httpPort}`;
    expect((await fetch(url(d, `/health?token=${d.token}`))).status).toBe(401);
    expect((await fetch(url(d, `/health?token=${d.token}`), { headers: { origin: own } })).status).toBe(401);
    const status = await new Promise<number | "open">((res) => {
      const w = new WebSocket(`ws://127.0.0.1:${d.httpPort}/?token=${d.token}`, { origin: own });
      w.on("unexpected-response", (_rq, rs) => res(rs.statusCode ?? 0));
      w.on("open", () => { w.close(); res("open"); });
      w.on("error", () => {});
    });
    expect(status).toBe(401);
  });
});

describe("idle shutdown", () => {
  it("closes and removes socket and lock after idleMs", async () => {
    let idle = false;
    const home = tempHome();
    const d = await startDaemon({ engine: new FakeEngine(), home, httpPort: 0, idleMs: 150, onIdle: () => (idle = true) });
    for (let i = 0; i < 40 && !idle; i++) await new Promise((r) => setTimeout(r, 50));
    expect(idle).toBe(true);
    expect(existsSync(d!.socketPath)).toBe(false);
    expect(existsSync(join(home, "run", "daemon.lock"))).toBe(false);
  });
});
