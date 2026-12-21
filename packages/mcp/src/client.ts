import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, openSync, readFileSync, mkdirSync, statSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defaultHome } from "../../../apps/daemon/src/paths.ts";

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

// run/status.json is written by the daemon while it starts (first run downloads drawio). Advisory: any problem reads as "no status".
function readStatus(home: string): { state: string; message: string; at: number } | null {
  try {
    const st = JSON.parse(readFileSync(join(runDir(home), "status.json"), "utf8"));
    return typeof st?.message === "string" && typeof st?.at === "number" ? st : null;
  } catch {
    return null;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Hash of the file a daemon is started from (same rule as apps/daemon/src/main.ts); null when it cannot be read.
export function buildOf(file: string): string | null {
  try {
    return createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 16);
  } catch {
    return null;
  }
}

// Whether a daemon of another build should be replaced by this proxy's: only when this proxy's code changed after the
// daemon started (a plugin update). An older proxy of another session leaves a newer daemon alone, so two sessions
// never take turns restarting it. An unknown start time keeps the daemon.
export function shouldReplace(mine: string | null, theirs: string | null | undefined, codeChangedAt: number, daemonStartedAt: number | null): boolean {
  if (mine === null || theirs === mine || daemonStartedAt === null) return false;
  return codeChangedAt > daemonStartedAt;
}

// Connects to the daemon socket, auto-starting a detached daemon when none runs.
export class DaemonClient {
  private conn?: Socket;
  private connecting?: Promise<Socket>;
  private pending = new Map<number, { res(v: any): void; rej(e: Error): void }>();
  private nextId = 1;
  private home: string;

  // checkBuild: before the first call, replace a running daemon of an older build (the MCP server sets it).
  constructor(opts: { home?: string; timeoutMs?: number; checkBuild?: boolean } = {}) {
    this.home = opts.home ?? defaultHome();
    this.timeoutMs = opts.timeoutMs ?? 15_000;
    if (!opts.checkBuild) this.check = Promise.resolve();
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

  private daemonMain(): string {
    return process.env.PAIRDRAW_DAEMON_MAIN ?? resolve(here, "../../../apps/daemon/src/main.ts");
  }

  private spawnDaemon(): void {
    const dir = runDir(this.home);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const main = this.daemonMain();
    const sub = process.env.PAIRDRAW_DAEMON_SUBCOMMAND; // the plugin bundle is one file: pairdraw.mjs daemon
    const log = openSync(join(dir, "daemon.log"), "a", 0o600);
    // --home is only a marker so the process can be found with ps/pgrep.
    const child = spawn(process.execPath, [main, ...(sub ? [sub] : []), `--home=${this.home}`], {
      detached: true,
      stdio: ["ignore", log, log],
      env: { ...process.env, PAIRDRAW_HOME: this.home },
    });
    child.unref();
    closeSync(log);
  }

  private async open(): Promise<Socket> {
    const lock = join(runDir(this.home), "daemon.lock");
    const t0 = Date.now();
    let deadline = t0 + this.timeoutMs;
    let delay = 25;
    let said = "";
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
      const st = readStatus(this.home);
      if (st && st.at >= t0) {
        if (st.state === "error") throw new Error(`pairdraw daemon could not start: ${st.message}`);
        // A slow first start (drawio download, Chrome) is not a failure: keep waiting while the daemon reports progress, up to 5 minutes.
        deadline = Math.max(deadline, Math.min(t0 + 300_000, st.at + 45_000));
        if (st.message !== said) console.error(`pairdraw: ${(said = st.message)}`);
      }
      await sleep(delay);
      delay = Math.min(delay * 1.5, 500);
    }
    const st = readStatus(this.home);
    if (st && st.at >= t0 && st.state !== "error") throw new Error(`pairdraw daemon is still starting (${st.message}); try again in a minute`);
    throw new Error(`cannot reach pairdraw daemon: ${(lastErr as Error)?.message}`);
  }

  private check?: Promise<unknown>;

  // Once per client: a daemon left running from before a plugin update does not know the new tools. Stop it (SIGTERM:
  // it saves and closes Chrome; open tabs reconnect) so the next connect starts this build.
  private async replaceOlderDaemon(): Promise<boolean> {
    const main = this.daemonMain();
    const mine = buildOf(main);
    if (mine === null) return false;
    const r = await this.send<{ pid: number; build?: string | null }>("ping", {});
    if (!r || typeof r.pid !== "number" || r.pid === process.pid || r.build === mine) return false;
    const started = startTime(r.pid);
    const startedAt = started === null ? NaN : Date.parse(started);
    let changedAt = 0;
    try {
      changedAt = statSync(main).mtimeMs;
    } catch {}
    if (!shouldReplace(mine, r.build, changedAt, Number.isNaN(startedAt) ? null : startedAt)) {
      console.error("pairdraw: the running daemon is another build; it is newer than this session's plugin, so it is kept");
      return false;
    }
    console.error(`pairdraw: the running daemon (pid ${r.pid}) is an older build; restarting it`);
    try {
      process.kill(r.pid, "SIGTERM");
    } catch {
      return false;
    }
    const end = Date.now() + 15_000;
    while (pidAlive(r.pid) && Date.now() < end) await sleep(100);
    this.conn?.destroy();
    this.conn = undefined;
    return true;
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
              console.error("pairdraw: ignoring a daemon line that is not JSON");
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
    // Every call waits for the one check, so none goes to a daemon that is being replaced. A failed check is ignored.
    await (this.check ??= this.ensure()
      .then(() => this.replaceOlderDaemon())
      .then((replaced) => (replaced ? this.ensure() : undefined))
      .catch(() => {}));
    return this.send<T>(method, params);
  }

  private async send<T>(method: string, params: unknown): Promise<T> {
    const s = await this.ensure();
    const id = this.nextId++;
    const ms = Number(process.env.PAIRDRAW_RPC_TIMEOUT_MS) > 0 ? Number(process.env.PAIRDRAW_RPC_TIMEOUT_MS) : 60_000;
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
