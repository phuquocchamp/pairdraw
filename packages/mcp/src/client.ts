import { execFileSync, spawn } from "node:child_process";
import { closeSync, openSync, readFileSync, mkdirSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

function runDir(home: string): string {
  return join(home, "run");
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e: any) {
    return e?.code === "EPERM";
  }
}

// Process start time as printed by ps (null when ps is unavailable). A reused pid has a different one.
function startTime(pid: number): string | null {
  try {
    const t = execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], {
      encoding: "utf8",
      env: { ...process.env, LC_ALL: "C" },
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return t || null;
  } catch {
    return null;
  }
}

// Lock content is "<pid> <start time>" (same rule as the daemon). A bare pid (older lock) is trusted while the pid is alive.
export function lockHolderAlive(content: string): boolean {
  const m = /^(\d+)(?: (.+))?$/.exec(content.trim());
  if (!m || !pidAlive(Number.parseInt(m[1], 10))) return false;
  if (m[2] === undefined) return true;
  const now = startTime(Number.parseInt(m[1], 10));
  return now === null || now === m[2];
}

function lockedPidAlive(lock: string): boolean {
  try {
    return lockHolderAlive(readFileSync(lock, "utf8"));
  } catch {
    return false;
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
            let m: any;
            try {
              m = JSON.parse(line);
            } catch {
              console.error("diagent: ignoring a daemon line that is not JSON");
              continue;
            }
            const p = this.pending.get(m?.id);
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
    const ms = Number(process.env.DIAGENT_RPC_TIMEOUT_MS) > 0 ? Number(process.env.DIAGENT_RPC_TIMEOUT_MS) : 60_000;
    return new Promise<T>((res, rej) => {
      if (!s.writable) return rej(new Error("daemon connection is not writable"));
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rej(new Error(`daemon call ${method} timed out after ${ms} ms`));
      }, ms);
      this.pending.set(id, { res: (v) => (clearTimeout(timer), res(v)), rej: (e) => (clearTimeout(timer), rej(e)) });
      s.write(JSON.stringify({ id, method, params }) + "\n", (err) => {
        if (!err) return;
        clearTimeout(timer);
        this.pending.delete(id);
        rej(err);
      });
    });
  }

  close(): void {
    this.conn?.destroy();
  }
}
