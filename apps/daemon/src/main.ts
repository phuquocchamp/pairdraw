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
  engine: await loadEngine(),
  httpPort: Number(process.env.DIAGENT_PORT ?? 4806),
  idleMs: idleMinutes * 60_000,
  onIdle: () => process.exit(0),
}).catch((e) => {
  console.error("daemon failed to start:", e);
  process.exit(1);
});
if (!d) process.exit(0); // another daemon already runs
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => void d.close().then(() => process.exit(0)));
console.error(`diagent daemon pid=${d.pid} socket=${d.socketPath} http=127.0.0.1:${d.httpPort}`);
