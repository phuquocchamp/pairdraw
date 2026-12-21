import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { startDaemon } from "./daemon.ts";
import { FakeEngine, type EngineApi } from "./engine-api.ts";
import { resolveDrawio, DrawioError } from "./drawio.ts";
import { describeStartupError } from "./chrome.ts";
import { clearStatus, writeStatus } from "./status.ts";
import { setWebapp } from "../../web/src/assets.ts";

async function loadEngine(): Promise<EngineApi> {
  if (process.env.PAIRDRAW_FAKE_ENGINE === "1") {
    return new FakeEngine({ delayMs: Number(process.env.PAIRDRAW_FAKE_DELAY_MS ?? 0) });
  }
  // The real engine is owned by another module; it must export createEngine(): Promise<EngineApi> | EngineApi.
  // Progress and failures go to run/status.json: the MCP client reads it while the socket does not exist yet.
  try {
    writeStatus(undefined, "starting", "starting the daemon");
    const webroot = await resolveDrawio((msg) => {
      console.error(`pairdraw: ${msg}`);
      writeStatus(undefined, "downloading", msg);
    });
    setWebapp(webroot);
    writeStatus(undefined, "starting", "starting Chrome");
    const mod: any = await import("./engine.ts");
    return await mod.createEngine({ webroot });
  } catch (e) {
    writeStatus(undefined, "error", e instanceof DrawioError ? e.message : describeStartupError(e));
    throw e;
  }
}

// Same rule as the MCP proxy (packages/mcp/src/client.ts): the hash of the file the process was started from.
let build: string | undefined;
try {
  build = createHash("sha256").update(readFileSync(process.argv[1])).digest("hex").slice(0, 16);
} catch {}

const idleMinutes = Number(process.env.PAIRDRAW_IDLE_MINUTES ?? 30);
const d = await startDaemon({
  build,
  engine: loadEngine, // after the lock: a losing daemon must not start Chrome
  httpPort: Number(process.env.PAIRDRAW_PORT ?? 4806),
  idleMs: idleMinutes * 60_000,
  onIdle: () => process.exit(0),
}).catch((e) => {
  console.error("daemon failed to start:", e);
  writeStatus(undefined, "error", e instanceof Error ? e.message : String(e));
  process.exit(1);
});
if (!d) process.exit(0); // another daemon already runs
clearStatus();
// d.close() also closes the engine, so no Chrome is left behind.
const shutdown = (code: number) => void d.close().catch(() => {}).finally(() => process.exit(code));
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => shutdown(0));
for (const ev of ["uncaughtException", "unhandledRejection"] as const) process.on(ev, (e) => { console.error(ev, e); shutdown(1); });
// Test hook: simulates a fatal error in the running daemon.
if (process.env.PAIRDRAW_TEST_FATAL_MS) setTimeout(() => { throw new Error("test fatal"); }, Number(process.env.PAIRDRAW_TEST_FATAL_MS));
console.error(`pairdraw daemon pid=${d.pid} socket=${d.socketPath} http=127.0.0.1:${d.httpPort}`);
