import { mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runDir } from "./paths.ts";

// Start-up status of the daemon, read by the MCP client while the socket does not exist yet.
// "starting" and "downloading" mean wait; "error" means the daemon exited and message says why.
export interface DaemonStatus {
  state: "starting" | "downloading" | "error";
  message: string;
  at: number; // ms since epoch
}

export const statusPath = (home?: string) => join(runDir(home), "status.json");

export function writeStatus(home: string | undefined, state: DaemonStatus["state"], message: string): void {
  try {
    mkdirSync(runDir(home), { recursive: true, mode: 0o700 });
    writeFileSync(statusPath(home), JSON.stringify({ state, message, at: Date.now() } satisfies DaemonStatus), { mode: 0o600 });
  } catch {} // status is advisory
}

export function clearStatus(home?: string): void {
  try {
    unlinkSync(statusPath(home));
  } catch {}
}
