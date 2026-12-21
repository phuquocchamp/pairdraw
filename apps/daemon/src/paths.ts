import { existsSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// PAIRDRAW_HOME, else ~/.pairdraw. A ~/.diagent left from before the rename to Pairdraw is moved there once, keeping history and state.
export function defaultHome(): string {
  if (process.env.PAIRDRAW_HOME) return process.env.PAIRDRAW_HOME;
  const home = join(homedir(), ".pairdraw");
  const legacy = join(homedir(), ".diagent");
  if (!existsSync(home) && existsSync(legacy)) {
    try {
      renameSync(legacy, home);
    } catch {} // the MCP client and the daemon may race: the loser finds the folder already moved
  }
  return home;
}

export function runDir(home = defaultHome()): string {
  return join(home, "run");
}
export const socketPath = (home?: string) => join(runDir(home), "daemon.sock");
export const lockPath = (home?: string) => join(runDir(home), "daemon.lock");
export const tokenPath = (home?: string) => join(runDir(home), "token");
export const stateDir = (home = defaultHome()) => join(home, "state");
export const historyDir = (home = defaultHome()) => join(home, "history");
