// Installs the plugin the way a user does (from a git marketplace, so Claude Code copies it into its cache) into a throwaway
// Claude config, then runs the MCP server from that cached copy. Nothing in the real ~/.claude or ~/.pairdraw is touched.
//   node scripts/test-plugin-install.mjs [--download] [--claude] [--keep]
//   --download  exercise the real drawio download (about 55 MB) instead of vendor/drawio
//   --claude    also run `claude -p` against the installed plugin (needs ANTHROPIC_API_KEY; skipped otherwise)
//   --keep      keep the temp folder
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { buildPlugin, ROOT } from "./build-plugin.mjs";

const args = new Set(process.argv.slice(2));
const log = (m) => console.log(`[plugin-install] ${m}`);
const check = (cond, msg) => {
  if (!cond) throw new Error(`ASSERT FAILED: ${msg}`);
  log(`ok: ${msg}`);
};
const run = (cmd, argv, opts = {}) => execFileSync(cmd, argv, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts });

// The user's real Claude plugin state must be byte-identical afterwards.
const real = ["settings.json", "plugins/installed_plugins.json", "plugins/known_marketplaces.json"].map((f) => join(homedir(), ".claude", f));
const fingerprint = () => real.map((f) => (existsSync(f) ? createHash("sha1").update(readFileSync(f)).digest("hex") : "absent")).join(",");
const realBefore = fingerprint();

// Short path: a unix socket path is limited to about 100 bytes, and the macOS tmpdir is long.
const T = mkdtempSync(join(existsSync("/tmp") ? "/tmp" : tmpdir(), "dgi-"));
const cfg = join(T, "claude");
const home = join(T, "pairdraw-home");
const project = join(T, "project");
for (const d of [cfg, home, project]) mkdirSync(d);
const env = { ...process.env, CLAUDE_CONFIG_DIR: cfg, PAIRDRAW_HOME: home, PAIRDRAW_PORT: "0", PAIRDRAW_IDLE_MINUTES: "5" };
for (const k of ["PAIRDRAW_DATA", "PAIRDRAW_DRAWIO_DIR", "PAIRDRAW_DRAWIO_URL", "PAIRDRAW_DRAWIO_SHA256", "CLAUDE_PLUGIN_DATA", "CLAUDE_PLUGIN_ROOT", "PAIRDRAW_SESSION", "PAIRDRAW_FAKE_ENGINE"]) delete env[k];
if (!args.has("--download")) env.PAIRDRAW_DRAWIO_DIR = join(ROOT, "vendor/drawio");
let client;

function stopDaemon() {
  try {
    const pid = Number.parseInt(readFileSync(join(home, "run", "daemon.lock"), "utf8"), 10);
    // Only the daemon of the temp home: its command line carries --home=<temp home>.
    const cmd = run("ps", ["-o", "command=", "-p", String(pid)]).trim();
    if (pid > 0 && cmd.includes(`--home=${home}`)) process.kill(pid, "SIGTERM");
  } catch {}
}

try {
  log(`temp folder ${T}`);
  log("1. build and validate");
  await buildPlugin();
  console.log(run("claude", ["plugin", "validate", ".", "--strict"], { cwd: ROOT, env }));

  log("2. snapshot of the working tree as a git repository (so uncommitted work is tested too)");
  const repo = join(T, "repo");
  mkdirSync(repo);
  for (const f of run("git", ["ls-files", "-co", "--exclude-standard", "--", ".claude-plugin", "plugin"], { cwd: ROOT }).split("\n").filter(Boolean)) {
    if (!existsSync(join(ROOT, f))) continue; // deleted but still indexed
    mkdirSync(join(repo, f, ".."), { recursive: true });
    cpSync(join(ROOT, f), join(repo, f));
  }
  const git = (...a) => run("git", ["-c", "user.name=test", "-c", "user.email=test@example.invalid", ...a], { cwd: repo });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "snapshot");
  const bare = join(T, "pairdraw.git");
  run("git", ["clone", "-q", "--bare", repo, bare]);

  log("3. add the marketplace (git source) and install into the isolated config");
  // A directory marketplace loads in place and would hide copy bugs; a git source is cloned and the plugin copied into the cache.
  writeFileSync(join(cfg, "settings.json"), JSON.stringify({ extraKnownMarketplaces: { pairdraw: { source: { source: "git", url: `file://${bare}` } } } }));
  run("claude", ["--setting-sources", "user", "-p", "/usage"], { cwd: project, env: { ...env, CLAUDE_CODE_SYNC_PLUGIN_INSTALL: "1" } });
  console.log(run("claude", ["plugin", "marketplace", "list"], { env }));
  console.log(run("claude", ["plugin", "install", "pairdraw@pairdraw"], { env }));
  const installed = JSON.parse(readFileSync(join(cfg, "plugins/installed_plugins.json"), "utf8")).plugins["pairdraw@pairdraw"]?.[0];
  check(installed, "pairdraw@pairdraw is recorded in the isolated installed_plugins.json");
  const cache = installed.installPath;
  check(cache.startsWith(join(cfg, "plugins/cache") + sep), `install path is the cache copy (${cache})`);
  check(!lstatSync(cache).isSymbolicLink() && realpathSync(cache) !== realpathSync(join(repo, "plugin")), "cache copy is a real copy, not a link to the source");
  for (const f of ["server/pairdraw.mjs", "server/assets/bridge.js", "node_modules/playwright-core/package.json", ".mcp.json", "bin/pairdraw", "package-lock.json"]) check(existsSync(join(cache, f)), `cache has ${f}`);

  log("4. nothing in the cache copy points outside the plugin root");
  const files = readdirSync(cache, { recursive: true }).map((f) => join(cache, f)).filter((f) => !f.includes(`${sep}node_modules${sep}`));
  for (const f of files) {
    const st = lstatSync(f);
    if (st.isSymbolicLink()) check(realpathSync(f).startsWith(realpathSync(cache) + sep), `symlink ${relative(cache, f)} stays inside`);
  }
  const configs = [".mcp.json", "hooks/hooks.json", ".claude-plugin/plugin.json", "bin/pairdraw", ...files.filter((f) => /\/(skills|agents)\/.*\.md$/.test(f)).map((f) => relative(cache, f))];
  const escaping = configs.filter((c) => readFileSync(join(cache, c), "utf8").includes("${CLAUDE_PLUGIN_ROOT}/.."));
  check(escaping.length === 0, `no file (${configs.length} checked) uses \${CLAUDE_PLUGIN_ROOT}/..${escaping.length ? `: ${escaping}` : ""}`);
  for (const c of configs) {
    const text = readFileSync(join(cache, c), "utf8");
    if (c.endsWith(".json")) check(!/"(\.\.\/|[^"]*\/\.\.\/)/.test(text), `${c} has no ../ path`); // bin/pairdraw uses $here/../server on purpose: still inside the plugin
    for (const m of text.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/([A-Za-z0-9_./-]+)/g)) {
      if (m[1].endsWith("/") || /\.\w+$/.test(m[1])) check(existsSync(join(cache, m[1].replace(/\/$/, ""))), `${c} -> \${CLAUDE_PLUGIN_ROOT}/${m[1]} exists in the cache copy`);
    }
  }
  const bundle = readFileSync(join(cache, "server/pairdraw.mjs"), "utf8");
  check(!bundle.includes(ROOT) && !bundle.includes(homedir()), "the bundle contains no path of this machine");

  log("5. start the MCP server exactly as .mcp.json says, from the cache copy");
  const dataDir = join(cfg, "plugins/data", "pairdraw-pairdraw");
  const sub = (s) => s.replaceAll("${CLAUDE_PLUGIN_ROOT}", cache).replaceAll("${CLAUDE_PLUGIN_DATA}", dataDir);
  const spec = JSON.parse(readFileSync(join(cache, ".mcp.json"), "utf8")).mcpServers.pairdraw;
  const serverEnv = { ...env };
  for (const [k, val] of Object.entries(spec.env ?? {})) serverEnv[k] = sub(val);
  client = new Client({ name: "plugin-install-test", version: "0" });
  await client.connect(new StdioClientTransport({ command: spec.command, args: spec.args.map(sub), env: serverEnv, cwd: project }));
  const tools = (await client.listTools()).tools.map((t) => t.name).sort();
  check(JSON.stringify(tools) === JSON.stringify(["add_note", "clear_notes", "diff_versions", "export_diagram", "get_diagram", "get_requests", "get_selection", "list_versions", "open_in_editor", "patch_diagram", "restore_version", "screenshot", "search_shapes"]), `tools: ${tools.join(", ")}`);

  const file = join(project, "flow.drawio");
  const call = (name, a) => client.callTool({ name, arguments: a }, undefined, { timeout: 10 * 60_000 });
  const json = (r) => JSON.parse(r.content[0].text);
  const t0 = Date.now();
  const created = json(await call("patch_diagram", { file, ops: [
    { op: "addNode", id: "start", label: "Start", shape: "ellipse" },
    { op: "addNode", id: "work", label: "Work" },
    { op: "addNode", id: "end", label: "End", shape: "ellipse" },
    { op: "addEdge", id: "e1", source: "start", target: "work" },
    { op: "addEdge", id: "e2", source: "work", target: "end" },
  ] }));
  log(`first diagram call took ${((Date.now() - t0) / 1000).toFixed(1)} s${args.has("--download") ? " (includes the drawio download)" : ""}`);
  check(created.ok === true && created.applied === 5, `create diagram: 5 ops applied`);
  const patched = json(await call("patch_diagram", { file, ops: [{ op: "update", id: "work", label: "Do the work" }] }));
  check(patched.ok === true, "patch: update a label");
  const got = json(await call("get_diagram", { file }));
  const nodes = got.pages[0].nodes;
  check(nodes.length === 3 && nodes.find((n) => n.id === "work")?.label === "Do the work", "get_diagram returns 3 nodes with the patched label");
  check(readFileSync(file, "utf8").includes("Do the work"), "the .drawio file on disk has the patch");
  const shot = await call("screenshot", { file });
  const png = Buffer.from(shot.content[0].data, "base64");
  check(shot.content[0].mimeType === "image/png" && png.length > 1000 && png.subarray(1, 4).toString() === "PNG", `screenshot is a PNG of ${png.length} bytes`);
  const open = json(await call("open_in_editor", { file }));
  check(/^http:\/\/127\.0\.0\.1:\d+\/open\?code=[0-9a-f]+/.test(open.url), `open_in_editor URL ${open.url.replace(/code=.*/, "code=...")}`);

  log("6. the editor is served from the bundled assets");
  const r1 = await fetch(open.url, { redirect: "manual" });
  check(r1.status === 302, "open link redirects");
  const cookie = r1.headers.get("set-cookie").split(";")[0];
  const base = new URL(open.url).origin;
  const page = await fetch(base + r1.headers.get("location"), { headers: { cookie } });
  const html = await page.text();
  check(page.status === 200 && html.includes("<title>Pairdraw</title>"), "index.html is drawio branded as Pairdraw (assets from plugin/server/assets)");
  const pre = await (await fetch(`${base}/js/PreConfig.js`, { headers: { cookie } })).text();
  check(pre.includes("DRAWIO_CONFIG") && /sync/i.test(pre), "PreConfig.js carries the Pairdraw scripts");
  check((await fetch(`${base}/favicon.ico`, { headers: { cookie } })).status === 200, "brand favicon is served");

  log("7. bin/pairdraw from the cache copy");
  const bin = join(cache, "bin/pairdraw");
  check((statSync(bin).mode & 0o111) !== 0, "bin/pairdraw is executable");
  const doc = run(bin, ["doctor"], { env, cwd: project });
  console.log(doc);
  check(/\[ok\] Google Chrome/.test(doc) && /\[ok\] playwright-core/.test(doc), "doctor reports Chrome and playwright-core");
  const url2 = run(bin, ["open", file], { env, cwd: project }).trim();
  check(/^http:\/\/127\.0\.0\.1:\d+\/open\?code=/.test(url2), "bin/pairdraw open prints an editor URL");
  if (args.has("--download")) {
    const dl = join(dataDir, "drawio/32.8.3");
    check(existsSync(join(dl, "index.html")) && existsSync(join(dl, "js/app.min.js")), `drawio 32.8.3 was downloaded into CLAUDE_PLUGIN_DATA (${dl})`);
    check(!existsSync(join(dl, "WEB-INF")), "WEB-INF was not extracted");
    check(!readdirSync(join(dataDir, "drawio")).some((n) => n.startsWith(".")), "no lock or temp folder left behind");
  }

  if (args.has("--claude")) {
    log("8. claude -p with the installed plugin");
    const auth = spawnSync("claude", ["auth", "status"], { env, encoding: "utf8" });
    if (!env.ANTHROPIC_API_KEY && auth.status !== 0) log("SKIP: the isolated Claude config is not logged in; set ANTHROPIC_API_KEY to run this step");
    else {
      const target = join(project, "claude.drawio");
      const out = run("claude", ["-p", `Use the pairdraw MCP tools to draw a flowchart with exactly 3 nodes (Start, Process, End) connected in order in ${target}. Reply with the word done.`,
        "--allowedTools", "mcp__plugin_pairdraw_pairdraw", "--max-turns", "20"], { env, cwd: project, timeout: 10 * 60_000 });
      console.log(out);
      check(existsSync(target) && (readFileSync(target, "utf8").match(/<mxCell [^>]*vertex="1"/g) ?? []).length >= 3, "claude drew at least 3 nodes into the file");
    }
  }
  check(fingerprint() === realBefore, "the real ~/.claude settings and plugin records are unchanged");
  log("PASS");
} catch (e) {
  console.error(`[plugin-install] FAIL: ${e?.message ?? e}`);
  process.exitCode = 1;
} finally {
  await client?.close().catch(() => {});
  stopDaemon();
  await new Promise((r) => setTimeout(r, 500));
  if (args.has("--keep")) log(`kept ${T}`);
  else rmSync(T, { recursive: true, force: true });
}
