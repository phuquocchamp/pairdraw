import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DaemonClient, lockHolderAlive } from "../src/client.ts";

const ROOT = "/private/tmp/claude-1574288596/s/612464129103/scratchpad/t6";
mkdirSync(ROOT, { recursive: true });

const servers: Server[] = [];
const clients: DaemonClient[] = [];
afterEach(() => {
  clients.splice(0).forEach((c) => c.close());
  servers.splice(0).forEach((s) => s.close());
  delete process.env.PAIRDRAW_RPC_TIMEOUT_MS;
});

// A fake daemon socket whose behavior per connection the test supplies.
async function fake(onConn: (c: Socket) => void) {
  const home = mkdtempSync(join(ROOT, "c"));
  mkdirSync(join(home, "run"), { recursive: true });
  const s = createServer(onConn);
  servers.push(s);
  await new Promise<void>((r) => s.listen(join(home, "run", "daemon.sock"), r));
  const client = new DaemonClient({ home });
  clients.push(client);
  return client;
}

describe("DaemonClient", () => {
  it("a call that gets no answer rejects after PAIRDRAW_RPC_TIMEOUT_MS", async () => {
    process.env.PAIRDRAW_RPC_TIMEOUT_MS = "300";
    const client = await fake(() => {});
    const t0 = Date.now();
    await expect(client.call("ping", {})).rejects.toThrow(/ping timed out after 300 ms/);
    expect(Date.now() - t0).toBeLessThan(3000);
  });

  it("a late answer after the timeout is ignored and later calls still work", async () => {
    process.env.PAIRDRAW_RPC_TIMEOUT_MS = "200";
    let first = true;
    const client = await fake((c) => {
      c.on("data", (d) => {
        const m = JSON.parse(d.toString());
        const reply = () => c.write(JSON.stringify({ id: m.id, result: "ok" }) + "\n");
        if (first) { first = false; setTimeout(reply, 400); } else reply();
      });
    });
    await expect(client.call("ping", {})).rejects.toThrow(/timed out/);
    await new Promise((r) => setTimeout(r, 300));
    expect(await client.call("ping", {})).toBe("ok");
  });

  it("a line that is not JSON does not crash the client", async () => {
    const client = await fake((c) => {
      c.on("data", (d) => {
        const m = JSON.parse(d.toString());
        c.write("this is not json\n" + JSON.stringify({ id: m.id, result: 42 }) + "\n");
      });
    });
    expect(await client.call("x", {})).toBe(42);
  });

  it("writing to a socket that is no longer writable rejects with a clear error", async () => {
    const client = await fake(() => {});
    process.env.PAIRDRAW_RPC_TIMEOUT_MS = "2000";
    const first = client.call("a", {}).catch(() => {});
    await new Promise((r) => setTimeout(r, 100));
    (client as any).conn.end();
    await expect(client.call("b", {})).rejects.toThrow(/not writable/);
    client.close();
    await first;
  });
});

describe("lockHolderAlive", () => {
  const start = (pid: number) =>
    execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", env: { ...process.env, LC_ALL: "C" } }).trim();

  it("a live pid with its recorded start time is alive", () => {
    expect(lockHolderAlive(`${process.pid} ${start(process.pid)}`)).toBe(true);
  });
  it("a live pid with another start time is a reused pid: not alive", () => {
    expect(lockHolderAlive(`${process.pid} Thu Jan  1 00:00:00 1970`)).toBe(false);
  });
  it("a bare pid is trusted while the pid is alive", () => {
    expect(lockHolderAlive(String(process.pid))).toBe(true);
  });
  it("a dead pid or garbage is not alive", () => {
    expect(lockHolderAlive("999999 Thu Jan  1 00:00:00 1970")).toBe(false);
    expect(lockHolderAlive("")).toBe(false);
    expect(lockHolderAlive("garbage")).toBe(false);
  });
});
