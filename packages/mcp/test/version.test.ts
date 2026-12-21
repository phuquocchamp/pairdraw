// A daemon left running from before a plugin update is replaced by a newer proxy, and never by an older one.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildOf, DaemonClient, shouldReplace } from "../src/client.ts";

const dir = mkdtempSync(join(tmpdir(), "pairdraw-version-"));
const home = join(dir, "home");
const main = resolve(import.meta.dirname, "../../../apps/daemon/src/main.ts");
// Two entry files with different content stand for two plugin builds; both start the same daemon.
const entry = (name: string) => {
  const f = join(dir, `${name}.ts`);
  writeFileSync(f, `// build ${name}\nawait import(${JSON.stringify(main)});\n`);
  return f;
};
const clients: DaemonClient[] = [];
const client = (file: string) => {
  process.env.PAIRDRAW_DAEMON_MAIN = file;
  const c = new DaemonClient({ home, checkBuild: true });
  clients.push(c);
  return c;
};
const env = { PAIRDRAW_FAKE_ENGINE: process.env.PAIRDRAW_FAKE_ENGINE, PAIRDRAW_PORT: process.env.PAIRDRAW_PORT, PAIRDRAW_DAEMON_MAIN: process.env.PAIRDRAW_DAEMON_MAIN };
process.env.PAIRDRAW_FAKE_ENGINE = "1";
process.env.PAIRDRAW_PORT = "0";

afterAll(async () => {
  const last = clients.at(-1);
  const pid = last ? (await last.call<{ pid: number }>("ping", {}).catch(() => null))?.pid : undefined;
  clients.forEach((c) => c.close());
  if (pid) process.kill(pid, "SIGTERM");
  for (const [k, v] of Object.entries(env)) v === undefined ? delete process.env[k] : (process.env[k] = v);
});

describe("shouldReplace", () => {
  it("replaces only an older daemon of another build", () => {
    expect(shouldReplace("a", "a", 2, 1)).toBe(false); // same build
    expect(shouldReplace("a", "b", 2, 1)).toBe(true); // code changed after the daemon started
    expect(shouldReplace("a", null, 2, 1)).toBe(true); // a daemon from before builds were reported
    expect(shouldReplace("a", "b", 1, 2)).toBe(false); // this proxy is the older one
    expect(shouldReplace("a", "b", 2, null)).toBe(false); // start time unknown
    expect(shouldReplace(null, "b", 2, 1)).toBe(false); // own build unknown
  });
});

describe("daemon build check", () => {
  it("a newer proxy restarts an older daemon, an older proxy keeps the newer one", async () => {
    const a = entry("a");
    const oldClient = client(a);
    const first = await oldClient.call<{ pid: number; build: string }>("ping", {});
    expect(first.build).toBe(buildOf(a));

    await new Promise((r) => setTimeout(r, 1100)); // ps reports start times to the second
    const b = entry("b");
    const newClient = client(b);
    const second = await newClient.call<{ pid: number; build: string }>("ping", {});
    expect(second.pid).not.toBe(first.pid);
    expect(second.build).toBe(buildOf(b));

    // A client of the old build that connects now leaves the newer daemon running.
    const lateOld = client(a);
    const third = await lateOld.call<{ pid: number; build: string }>("ping", {});
    expect(third.pid).toBe(second.pid);
    // The first client reconnects to the new daemon too.
    expect((await oldClient.call<{ pid: number }>("ping", {})).pid).toBe(second.pid);
  }, 60_000);
});
