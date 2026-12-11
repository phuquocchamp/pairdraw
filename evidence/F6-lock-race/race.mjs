// Mirror of the "exactly one of six" test, with diagnostics. Usage: node race.mjs <iterations>
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
const root = "/private/tmp/claude-1574288596/s/612464129103/scratchpad/f6/homes";
mkdirSync(root, { recursive: true });
const main = "/Users/qtphoang/Dev/Works/Indie/diagent/apps/daemon/src/main.ts";
const N = Number(process.argv[2] ?? 20);
let bad = 0; const lastLoser = []; let owners2 = 0; const takeovers = []; const gaps = [];
for (let it = 0; it < N; it++) {
  const home = mkdtempSync(join(root, "h"));
  mkdirSync(join(home, "run"), { recursive: true });
  const dead = spawn(process.execPath, ["-e", "0"], { stdio: "ignore" });
  await new Promise((r) => dead.once("exit", r));
  writeFileSync(join(home, "run", "daemon.lock"), String(dead.pid));
  const env = { ...process.env, DIAGENT_HOME: home, DIAGENT_FAKE_ENGINE: "1", DIAGENT_PORT: "0" };
  const t0 = Date.now();
  const kids = Array.from({ length: 6 }, () => {
    const k = spawn(process.execPath, [main], { env, stdio: ["ignore", "ignore", "pipe"] });
    k.err = ""; k.stderr.on("data", (d) => (k.err += d));
    k.on("exit", (c) => (k.exitAt = Date.now() - t0));
    return k;
  });
  const lockF = join(home, "run", "daemon.lock"); let takeover;
  const poll = setInterval(() => { try { if (takeover === undefined && / /.test(readFileSync(lockF, "utf8"))) takeover = Date.now() - t0; } catch {} }, 5);
  await new Promise((r) => setTimeout(r, 1500));
  const alive = kids.filter((k) => k.exitCode === null && k.signalCode === null);
  if (alive.length !== 1) {
    bad++;
    const lock = existsSync(join(home, "run", "daemon.lock")) ? readFileSync(join(home, "run", "daemon.lock"), "utf8") : "<none>";
    await new Promise((r) => setTimeout(r, 3000));
    console.log(`iter ${it}: alive@1500=${alive.length} pids=${alive.map((k) => k.pid)} lock="${lock}"`);
    for (const k of kids) console.log(`  pid ${k.pid} exit=${k.exitCode}/${k.signalCode} at=${k.exitAt ?? "still alive@4500"} owner=${/daemon pid=/.test(k.err)} err=${k.err.trim().slice(0, 200)}`);
  }
  await new Promise((r) => setTimeout(r, alive.length === 1 ? 1500 : 0));
  const ex = kids.filter((k) => k.exitAt !== undefined).map((k) => k.exitAt);
  clearInterval(poll); if (takeover !== undefined) takeovers.push(takeover);
  if (ex.length) lastLoser.push(Math.max(...ex)); if (ex.length && takeover !== undefined) gaps.push(Math.max(...ex) - takeover);
  if (kids.filter((k) => /daemon pid=/.test(k.err)).length > 1) owners2++;
  for (const k of kids) k.kill("SIGTERM");
  await Promise.all(kids.map((k) => (k.exitCode === null && k.signalCode === null ? new Promise((r) => k.once("exit", r)) : null)));
}
const st = (a) => { a.sort((x, y) => x - y); const q = (p) => a[Math.min(a.length - 1, Math.floor(p * a.length))]; return `p50=${q(0.5)} p90=${q(0.9)} max=${q(1)}`; };
console.log(`bad ${bad}/${N} doubleOwner=${owners2} lastLoserExit ms ${st(lastLoser)} | takeover ms ${st(takeovers)} | lastLoserExit-takeover ms ${st(gaps)}`);
