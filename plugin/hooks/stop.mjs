import { readFileSync, existsSync } from "node:fs";
import { connect } from "node:net";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readSession } from "./session.mjs";

const input = JSON.parse(readFileSync(0, "utf8") || "{}");

// Already continuing because of this hook: let Claude stop instead of looping.
if (input.stop_hook_active) process.exit(0);

const state = readSession(input);
const touched = state?.touched ?? [];
if (!touched.length) process.exit(0);

const TOTAL_MS = 5000;
const deadline = Date.now() + TOTAL_MS;
// Hard stop: a hung socket or slow lint must never keep Claude from finishing.
setTimeout(() => process.exit(0), TOTAL_MS).unref();

// One connection, newline-delimited JSON-RPC, method "lint" (see apps/daemon/src/daemon.ts).
function daemonLinter() {
  const home = process.env.DIAGENT_HOME || join(homedir(), ".diagent");
  const path = join(home, "run", "daemon.sock");
  if (!existsSync(path)) return Promise.resolve(null);
  return new Promise((res) => {
    const s = connect(path);
    const pending = new Map();
    let buf = "";
    let nextId = 1;
    const fail = () => {
      for (const p of pending.values()) p(null);
      pending.clear();
      s.destroy();
      res(null);
    };
    s.setEncoding("utf8");
    s.on("error", fail);
    s.on("close", fail);
    s.on("data", (chunk) => {
      buf += chunk;
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        try {
          const m = JSON.parse(line);
          pending.get(m.id)?.(m.error || !Array.isArray(m.result) ? null : m.result);
          pending.delete(m.id);
        } catch {}
      }
    });
    s.once("connect", () =>
      res(
        (file) =>
          new Promise((r) => {
            const id = nextId++;
            const t = setTimeout(() => r(null), Math.max(200, deadline - Date.now() - 500));
            pending.set(id, (v) => (clearTimeout(t), r(v)));
            s.write(JSON.stringify({ id, method: "lint", params: { file, session: input.session_id } }) + "\n");
          }),
      ),
    );
  });
}

let lintL0;
async function l0(file) {
  // Dev layout: the plugin sits next to packages/. Node strips the types of the .ts source.
  lintL0 ??= (await import(pathToFileURL(resolve(import.meta.dirname, "../../packages/lint/src/index.ts")).href)).lintFile;
  return lintL0(file);
}

const daemon = await daemonLinter();
const byFile = new Map();
for (const f of touched) {
  const file = resolve(input.cwd || process.cwd(), f);
  if (!existsSync(file)) continue; // deleted or moved: nothing to check
  let issues = daemon ? await daemon(file) : null;
  if (!issues) issues = await l0(file).catch(() => []);
  const errors = issues.filter((i) => i.severity === "error");
  if (errors.length) byFile.set(file, errors);
}
if (!byFile.size) process.exit(0);

const fmt = (i) => `  - [${i.rule}] ${i.message} (ids: ${(i.ids || []).join(", ") || "none"})${i.hint ? ` Hint: ${i.hint}` : ""}`;
const reason =
  `Diagrams touched this session still have errors. Fix them with patch_diagram:\n` +
  [...byFile].map(([f, errs]) => `${f} (${errs.length} error(s))\n${errs.map(fmt).join("\n")}`).join("\n");
process.stdout.write(JSON.stringify({ decision: "block", reason }));
process.exit(0);
