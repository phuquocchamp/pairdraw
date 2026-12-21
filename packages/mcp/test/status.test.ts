import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DaemonClient } from "../src/client.ts";

const homes: string[] = [];
afterEach(() => {
  homes.splice(0).forEach((h) => rmSync(h, { recursive: true, force: true }));
  delete process.env.PAIRDRAW_DAEMON_MAIN;
});

function homeWithStatus(status: object): string {
  const home = mkdtempSync(join(tmpdir(), "dgs-"));
  homes.push(home);
  mkdirSync(join(home, "run"), { recursive: true });
  writeFileSync(join(home, "run", "status.json"), JSON.stringify(status));
  return home;
}

describe("daemon start-up status", () => {
  it("a daemon that reported an error fails the call at once with the reason", async () => {
    process.env.PAIRDRAW_DAEMON_MAIN = join(tmpdir(), "no-such-daemon.js"); // spawns and exits immediately
    const home = homeWithStatus({ state: "error", message: "Cannot download draw.io 32.8.3 (offline)", at: Date.now() + 60_000 });
    const t0 = Date.now();
    await expect(new DaemonClient({ home, timeoutMs: 20_000 }).call("ping", {})).rejects.toThrow(/could not start: Cannot download draw\.io 32\.8\.3 \(offline\)/);
    expect(Date.now() - t0).toBeLessThan(3000);
  });

  it("an error from an earlier run is ignored", async () => {
    process.env.PAIRDRAW_DAEMON_MAIN = join(tmpdir(), "no-such-daemon.js");
    const home = homeWithStatus({ state: "error", message: "old failure", at: Date.now() - 60_000 });
    await expect(new DaemonClient({ home, timeoutMs: 400 }).call("ping", {})).rejects.toThrow(/cannot reach pairdraw daemon/);
  });
});
