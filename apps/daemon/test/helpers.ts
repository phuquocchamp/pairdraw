import { mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";

const ROOT = "/private/tmp/claude-1574288596/s/612464129103/scratchpad/t6";

// Short paths: unix socket paths are limited to about 104 bytes on macOS.
export function tempHome(): string {
  mkdirSync(ROOT, { recursive: true });
  return mkdtempSync(join(ROOT, "h"));
}
