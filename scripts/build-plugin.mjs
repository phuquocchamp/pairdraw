// Bundles the daemon, MCP proxy and CLI into plugin/server/pairdraw.mjs and copies the runtime assets next to it.
// Deterministic: same sources and same pnpm lockfile give the same bytes (checked by scripts/check-plugin-build.mjs).
import { build } from "esbuild";
import { cpSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Bundled: ws, zod and the MCP SDK are pure JS, so they live in the bundle and the plugin installs only playwright-core.
// External: playwright-core (large, loads its own files at run time); Claude Code installs it from plugin/package-lock.json.
export async function buildPlugin(outDir = join(ROOT, "plugin/server")) {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  await build({
    absWorkingDir: ROOT,
    entryPoints: ["apps/daemon/src/pairdraw.ts"],
    outfile: join(outDir, "pairdraw.mjs"),
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    external: ["playwright-core"],
    define: { "process.env.PAIRDRAW_BUNDLED": '"1"' },
    banner: { js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);' },
    legalComments: "none",
    charset: "utf8",
    logLevel: "warning",
  });

  const assets = join(outDir, "assets");
  const at = (...p) => join(ROOT, ...p);
  mkdirSync(join(assets, "web"), { recursive: true });
  for (const f of readdirSync(at("apps/web/src")).sort()) if (f.endsWith(".js")) cpSync(at("apps/web/src", f), join(assets, "web", f));
  cpSync(at("apps/web/src/brand"), join(assets, "web/brand"), { recursive: true });
  cpSync(at("assets/brand"), join(assets, "brand"), { recursive: true, filter: (s) => !s.endsWith("README.md") });
  cpSync(at("NOTICE"), join(assets, "NOTICE"));
  cpSync(at("vendor/drawio/LICENSE"), join(assets, "drawio-LICENSE"));
  cpSync(at("packages/bridge/src/bridge.js"), join(assets, "bridge.js"));
  cpSync(at("apps/daemon/src/engine-sync.js"), join(assets, "engine-sync.js"));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildPlugin();
  console.log("built plugin/server");
}
