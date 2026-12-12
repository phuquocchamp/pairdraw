import { homedir } from "node:os";
import { join } from "node:path";

export function runDir(home = process.env.DIAGENT_HOME ?? join(homedir(), ".diagent")): string {
  return join(home, "run");
}
export const socketPath = (home?: string) => join(runDir(home), "daemon.sock");
export const lockPath = (home?: string) => join(runDir(home), "daemon.lock");
export const tokenPath = (home?: string) => join(runDir(home), "token");
export const stateDir = (home = process.env.DIAGENT_HOME ?? join(homedir(), ".diagent")) => join(home, "state");
export const historyDir = (home = process.env.DIAGENT_HOME ?? join(homedir(), ".diagent")) => join(home, "history");
