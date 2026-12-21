import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startDaemon } from "../src/daemon.ts";
import { FakeEngine, type EngineApi } from "../src/engine-api.ts";
import { tempHome } from "./helpers.ts";

const main = join(import.meta.dirname, "../src/main.ts");

function descendants(pid: number): number[] {
  const rows = execFileSync("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8" }).trim().split("\n")
    .map((l) => l.trim().split(/\s+/).map(Number));
  const out: number[] = [];
  const todo = [pid];
  while (todo.length) {
    const p = todo.pop()!;
    for (const [c, pp] of rows) if (pp === p) { out.push(c); todo.push(c); }
  }
  return out;
}
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (f: () => boolean, ms = 20000) => {
  const end = Date.now() + ms;
  while (!f() && Date.now() < end) await new Promise((r) => setTimeout(r, 100));
  return f();
};

describe("single-instance lock comes before the engine", () => {
  it("two daemons started at once create only one engine", async () => {
    const home = tempHome();
    let created = 0;
    const factory = async (): Promise<EngineApi> => { created++; await new Promise((r) => setTimeout(r, 50)); return new FakeEngine(); };
    const rs = await Promise.all([
      startDaemon({ engine: factory, home, httpPort: 0 }),
      startDaemon({ engine: factory, home, httpPort: 0 }),
    ]);
    expect(rs.filter(Boolean)).toHaveLength(1);
    expect(created).toBe(1);
    await rs.find(Boolean)!.close();
  });

  it("a factory that throws releases the lock", async () => {
    const home = tempHome();
    await expect(startDaemon({ engine: async () => { throw new Error("boom"); }, home, httpPort: 0 })).rejects.toThrow("boom");
    const d = await startDaemon({ engine: new FakeEngine(), home, httpPort: 0 });
    expect(d).not.toBeNull();
    await d!.close();
  });

  it("close closes the engine", async () => {
    let closed = 0;
    const engine = Object.assign(new FakeEngine(), { close: async () => { closed++; } });
    const d = await startDaemon({ engine, home: tempHome(), httpPort: 0 });
    await d!.close();
    await d!.close();
    expect(closed).toBe(1);
  });
});

describe("real daemon process leaves no Chrome behind", () => {
  let child: ChildProcess | undefined;
  afterEach(() => { if (child?.pid && alive(child.pid)) child.kill("SIGKILL"); });

  async function startReal(extraEnv: Record<string, string> = {}) {
    const home = tempHome();
    child = spawn(process.execPath, [main], {
      stdio: "ignore",
      env: { ...process.env, PAIRDRAW_HOME: home, PAIRDRAW_PORT: "0", ...extraEnv },
    });
    expect(await until(() => existsSync(join(home, "run", "daemon.sock")))).toBe(true);
    const kids = descendants(child.pid!);
    expect(kids.length).toBeGreaterThan(0); // Chrome is running
    return kids;
  }

  it("SIGTERM", async () => {
    const kids = await startReal();
    child!.kill("SIGTERM");
    expect(await until(() => !alive(child!.pid!))).toBe(true);
    expect(await until(() => kids.every((p) => !alive(p)))).toBe(true);
  });

  it("idle shutdown", async () => {
    const kids = await startReal({ PAIRDRAW_IDLE_MINUTES: "0.05" });
    expect(await until(() => !alive(child!.pid!))).toBe(true);
    expect(await until(() => kids.every((p) => !alive(p)))).toBe(true);
  });

  it("fatal error", async () => {
    const kids = await startReal({ PAIRDRAW_TEST_FATAL_MS: "200" });
    expect(await until(() => !alive(child!.pid!))).toBe(true);
    expect(await until(() => kids.every((p) => !alive(p)))).toBe(true);
  });
});
