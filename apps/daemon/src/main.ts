import { startDaemon } from "./daemon.ts";
import { FakeEngine, type EngineApi } from "./engine-api.ts";

async function loadEngine(): Promise<EngineApi> {
  if (process.env.DIAGENT_FAKE_ENGINE === "1") {
    return new FakeEngine({ delayMs: Number(process.env.DIAGENT_FAKE_DELAY_MS ?? 0) });
  }
  // The real engine is owned by another module; it must export createEngine(): Promise<EngineApi> | EngineApi.
  const mod: any = await import("./engine.ts");
  return await mod.createEngine();
}

const idleMinutes = Number(process.env.DIAGENT_IDLE_MINUTES ?? 30);
const d = await startDaemon({
  engine: loadEngine, // after the lock: a losing daemon must not start Chrome
  httpPort: Number(process.env.DIAGENT_PORT ?? 4806),
  idleMs: idleMinutes * 60_000,
  onIdle: () => process.exit(0),
}).catch((e) => {
  console.error("daemon failed to start:", e);
  process.exit(1);
});
if (!d) process.exit(0); // another daemon already runs
// d.close() also closes the engine, so no Chrome is left behind.
const shutdown = (code: number) => void d.close().catch(() => {}).finally(() => process.exit(code));
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => shutdown(0));
for (const ev of ["uncaughtException", "unhandledRejection"] as const) process.on(ev, (e) => { console.error(ev, e); shutdown(1); });
// Test hook: simulates a fatal error in the running daemon.
if (process.env.DIAGENT_TEST_FATAL_MS) setTimeout(() => { throw new Error("test fatal"); }, Number(process.env.DIAGENT_TEST_FATAL_MS));
console.error(`diagent daemon pid=${d.pid} socket=${d.socketPath} http=127.0.0.1:${d.httpPort}`);
