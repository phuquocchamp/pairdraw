// Fails when the committed plugin/server differs from a fresh build.
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { buildPlugin, ROOT } from "./build-plugin.mjs";

const files = (dir) => readdirSync(dir, { recursive: true }).filter((f) => statSync(join(dir, f)).isFile()).sort();

const tmp = mkdtempSync(join(tmpdir(), "pairdraw-build-"));
try {
  const fresh = join(tmp, "server");
  await buildPlugin(fresh);
  const committed = join(ROOT, "plugin/server");
  const a = files(committed), b = files(fresh);
  const problems = [];
  for (const f of new Set([...a, ...b])) {
    if (!a.includes(f)) problems.push(`missing from plugin/server: ${f}`);
    else if (!b.includes(f)) problems.push(`not produced by the build: ${f}`);
    else if (!readFileSync(join(committed, f)).equals(readFileSync(join(fresh, f)))) problems.push(`differs: ${f}`);
  }
  if (problems.length) {
    console.error(`plugin/server is out of date (${relative(ROOT, committed)}):\n  ${problems.join("\n  ")}\nRun: pnpm build:plugin, then commit plugin/server`);
    process.exit(1);
  }
  console.log(`plugin/server matches a fresh build (${a.length} files)`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
