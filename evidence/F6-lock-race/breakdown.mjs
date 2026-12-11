// performance.now() in the child is ms since its process start, so "enter" is node boot + imports.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const root = "/private/tmp/claude-1574288596/s/612464129103/scratchpad/f6/homes";
const main = "/Users/qtphoang/Dev/Works/Indie/diagent/apps/daemon/src/main.ts";
const rows = [];
for (let it = 0; it < Number(process.argv[2] ?? 15); it++) {
  const home = mkdtempSync(join(root, "b"));
  mkdirSync(join(home, "run"), { recursive: true });
  writeFileSync(join(home, "run", "daemon.lock"), "999999");
  const env = { ...process.env, DIAGENT_HOME: home, DIAGENT_FAKE_ENGINE: "1", DIAGENT_PORT: "0", F6_T: "1" };
  const kids = Array.from({ length: 6 }, () => { const k = spawn(process.execPath, [main], { env, stdio: ["ignore", "ignore", "pipe"] }); k.err = ""; k.stderr.on("data", (d) => (k.err += d)); return k; });
  await new Promise((r) => setTimeout(r, 2500));
  for (const k of kids) { const m = /F6 enter=(\d+) ps=(\d+) (won|lost)=(\d+)/.exec(k.err); if (m) rows.push({ enter: +m[1], ps: +m[2], kind: m[3], done: +m[4] }); k.kill("SIGTERM"); }
  await Promise.all(kids.map((k) => (k.exitCode === null && k.signalCode === null ? new Promise((r) => k.once("exit", r)) : null)));
}
const st = (a) => { a.sort((x, y) => x - y); const q = (p) => a[Math.min(a.length - 1, Math.floor(p * a.length))]; return `p50=${q(0.5)} p90=${q(0.9)} max=${q(1)}`; };
console.log(`n=${rows.length} bootToAcquire ${st(rows.map((r) => r.enter))} | ownPs ${st(rows.map((r) => r.ps))} | acquireTotal ${st(rows.map((r) => r.done - r.enter))} | loserCheck(after ownPs) ${st(rows.filter((r) => r.kind === "lost").map((r) => r.done - r.enter - r.ps))}`);
