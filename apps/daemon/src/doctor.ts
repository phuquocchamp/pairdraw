import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { connect } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { BUNDLED } from "../../web/src/assets.ts";
import { CHROME_HELP, findChrome } from "./chrome.ts";
import { DRAWIO_VERSION, dataDir, drawioDir, isReady, webappOf } from "./drawio.ts";
import { socketPath } from "./paths.ts";
import { statusPath } from "./status.ts";

const MIN_NODE = 22;

// Prints one line per check and returns the exit code: 1 when something blocks Diagent, else 0.
export async function doctor(): Promise<number> {
  let bad = 0;
  const line = (tag: "ok" | "FAIL" | "info", text: string) => {
    if (tag === "FAIL") bad++;
    console.log(`[${tag}] ${text}`);
  };

  const major = Number(process.versions.node.split(".")[0]);
  major >= MIN_NODE ? line("ok", `Node ${process.versions.node}`) : line("FAIL", `Node ${process.versions.node} is too old; Diagent needs Node ${MIN_NODE} or newer (https://nodejs.org)`);

  try {
    // Resolved from the bundle's own folder: Claude Code installs it next to the bundle when it installs the plugin.
    const v = JSON.parse(readFileSync(createRequire(import.meta.url).resolve("playwright-core/package.json"), "utf8")).version;
    line("ok", `playwright-core ${v}`);
  } catch {
    line("FAIL", "playwright-core is not installed. Claude Code installs it when it installs the plugin (npm must be on PATH). Reinstall the plugin: claude plugin uninstall diagent@diagent && claude plugin install diagent@diagent");
  }

  const chrome = findChrome();
  chrome ? line("ok", `Google Chrome: ${chrome}`) : line("FAIL", CHROME_HELP);

  const env = process.env.DIAGENT_DRAWIO_DIR;
  if (env) {
    const w = webappOf(env);
    w ? line("ok", `draw.io from DIAGENT_DRAWIO_DIR: ${w}`) : line("FAIL", `DIAGENT_DRAWIO_DIR=${env} has no index.html`);
  } else if (!BUNDLED) {
    line("ok", "draw.io from vendor/drawio (running from the repository)");
  } else {
    const dest = drawioDir();
    isReady(dest)
      ? line("ok", `draw.io ${DRAWIO_VERSION} downloaded: ${dest}`)
      : line("info", `draw.io ${DRAWIO_VERSION} is not downloaded yet. It downloads once (about 55 MB) on the first diagram call, into ${dataDir()}/drawio/`);
  }

  const sock = socketPath();
  const up = await new Promise<boolean>((res) => {
    const s = connect(sock);
    s.once("connect", () => (s.destroy(), res(true)));
    s.once("error", () => res(false));
  });
  line("info", up ? `daemon running (${sock})` : `daemon not running; it starts on the first diagram call (home ${process.env.DIAGENT_HOME ?? join(homedir(), ".diagent")})`);
  if (!up && existsSync(statusPath())) {
    try {
      const st = JSON.parse(readFileSync(statusPath(), "utf8"));
      line(st.state === "error" ? "FAIL" : "info", `last daemon start: ${st.state}: ${st.message}`);
    } catch {}
  }
  return bad ? 1 : 0;
}
