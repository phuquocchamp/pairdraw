import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync, mkdirSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

function runDir(home: string): string {
  return join(home, "run");
}

function lockedPidAlive(lock: string): boolean {
  try {
    const pid = Number.parseInt(readFileSync(lock, "utf8"), 10);
    if (!Number.isFinite(pid)) return false;
    process.kill(pid, 0);
    return true;
  } catch (e: any) {
    return e?.code === "EPERM";
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Connects to the daemon socket, auto-starting a detached daemon when none runs.
export class DaemonClient {
  private conn?: Socket;
  private connecting?: Promise<Socket>;
  private pending = new Map<number, { res(v: any): void; rej(e: Error): void }>();
  private nextId = 1;
  private home: string;

  constructor(opts: { home?: string; timeoutMs?: number } = {}) {
    this.home = opts.home ?? process.env.DIAGENT_HOME ?? join(homedir(), ".diagent");
    this.timeoutMs = opts.timeoutMs ?? 15_000;
  }
  private timeoutMs: number;

  private tryConnect(): Promise<Socket> {
    const path = join(runDir(this.home), "daemon.sock");
    return new Promise((res, rej) => {
      const s = connect(path);
      s.once("connect", () => res(s));
      s.once("error", rej);
    });
  }

  private spawnDaemon(): void {
    const dir = runDir(this.home);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const main = process.env.DIAGENT_DAEMON_MAIN ?? resolve(here, "../../../apps/daemon/src/main.ts");
    const log = openSync(join(dir, "daemon.log"), "a", 0o600);
    // --home is only a marker so the process can be found with ps/pgrep.
    const child = spawn(process.execPath, [main, `--home=${this.home}`], {
      detached: true,
      stdio: ["ignore", log, log],
      env: { ...process.env, DIAGENT_HOME: this.home },
    });
    child.unref();
    closeSync(log);
  }

  private async open(): Promise<Socket> {
    const lock = join(runDir(this.home), "daemon.lock");
    const deadline = Date.now() + this.timeoutMs;
    let delay = 25;
    let lastErr: unknown;
    let lastSpawn = 0;
    while (Date.now() < deadline) {
      try {
        return await this.tryConnect();
      } catch (e) {
        lastErr = e;
      }
      // Spawn only when nobody holds a live lock; a live lock means a daemon is still starting.
      if (!lockedPidAlive(lock) && Date.now() - lastSpawn > 2000) {
        lastSpawn = Date.now();
        this.spawnDaemon();
      }
      await sleep(delay);
      delay = Math.min(delay * 1.5, 500);
    }
    throw new Error(`cannot reach diagent daemon: ${(lastErr as Error)?.message}`);
  }

  private async ensure(): Promise<Socket> {
    if (this.conn && !this.conn.destroyed) return this.conn;
    this.connecting ??= this.open().then(
      (s) => {
        this.connecting = undefined;
        this.conn = s;
        let buf = "";
        s.setEncoding("utf8");
        s.on("data", (chunk: string) => {
          buf += chunk;
          let nl: number;
          while ((nl = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, nl);
            buf = buf.slice(nl + 1);
            if (!line.trim()) continue;
            const m = JSON.parse(line);
            const p = this.pending.get(m.id);
            if (!p) continue;
            this.pending.delete(m.id);
            m.error ? p.rej(new Error(m.error.message)) : p.res(m.result);
          }
        });
        s.on("error", () => {});
        s.on("close", () => {
          if (this.conn === s) this.conn = undefined;
          for (const p of this.pending.values()) p.rej(new Error("daemon connection closed"));
          this.pending.clear();
        });
        return s;
      },
      (e) => {
        this.connecting = undefined;
        throw e;
      },
    );
    return this.connecting;
  }

  async call<T = any>(method: string, params: unknown): Promise<T> {
    const s = await this.ensure();
    const id = this.nextId++;
    return new Promise<T>((res, rej) => {
      this.pending.set(id, { res, rej });
      s.write(JSON.stringify({ id, method, params }) + "\n");
    });
  }

  close(): void {
    this.conn?.destroy();
  }
}
