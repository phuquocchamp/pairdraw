import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Per-file state that outlives a daemon restart (agent notes, activity log): one JSON file per canonical diagram path
// under <home>/state/, owner-only. Writes are debounced and atomic; close() flushes what is pending.
export function createStateStore(dir: string, delayMs = 300) {
  const timers = new Map<string, { timer: NodeJS.Timeout; get: () => object }>();
  const pathOf = (file: string) => join(dir, createHash("sha256").update(file).digest("hex").slice(0, 32) + ".json");

  function write(file: string, data: object) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const path = pathOf(file);
    const tmp = `${path}.${process.pid}.tmp`;
    try {
      writeFileSync(tmp, JSON.stringify({ file, ...data }), { mode: 0o600 });
      renameSync(tmp, path);
    } catch (e) {
      try { unlinkSync(tmp); } catch {}
      console.error(`pairdraw: cannot save state of ${file}: ${(e as Error).message}`);
    }
  }

  return {
    load(file: string): Record<string, unknown> | null {
      try {
        const v = JSON.parse(readFileSync(pathOf(file), "utf8"));
        return v && typeof v === "object" && v.file === file ? v : null;
      } catch {
        return null;
      }
    },
    save(file: string, get: () => object) {
      const old = timers.get(file);
      if (old) clearTimeout(old.timer);
      const timer = setTimeout(() => {
        timers.delete(file);
        write(file, get());
      }, delayMs);
      timer.unref();
      timers.set(file, { timer, get });
    },
    flush() {
      for (const [file, t] of timers) {
        clearTimeout(t.timer);
        write(file, t.get());
      }
      timers.clear();
    },
  };
}
export type StateStore = ReturnType<typeof createStateStore>;
