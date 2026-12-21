// Single entry of the plugin bundle (plugin/server/pairdraw.mjs): pairdraw.mjs mcp | daemon | open <file> | doctor
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

const cmd = process.argv[2];
const self = fileURLToPath(import.meta.url);

// The MCP proxy spawns the daemon from this same file.
process.env.PAIRDRAW_DAEMON_MAIN ??= self;
process.env.PAIRDRAW_DAEMON_SUBCOMMAND ??= "daemon";

// The plugin runs from <plugins>/cache/<marketplace>/<plugin>/<version>/server/ and keeps its data in <plugins>/data/<plugin>-<marketplace>/.
// .mcp.json passes CLAUDE_PLUGIN_DATA through PAIRDRAW_DATA; the Bash tool (bin/pairdraw) gets neither, so derive it from the path.
if (!process.env.PAIRDRAW_DATA) {
  const parts = dirname(self).split(sep);
  const i = parts.lastIndexOf("cache");
  if (process.env.CLAUDE_PLUGIN_DATA) process.env.PAIRDRAW_DATA = process.env.CLAUDE_PLUGIN_DATA;
  else if (i > 0 && parts.length === i + 5) {
    const id = `${parts[i + 2]}@${parts[i + 1]}`.replace(/[^A-Za-z0-9_-]/g, "-");
    process.env.PAIRDRAW_DATA = join(parts.slice(0, i).join(sep) || sep, "data", id);
  }
}

if (cmd === "mcp" || cmd === "open") await import("../../../packages/mcp/src/cli.ts"); // cli.ts reads argv[2]: "open" prints a URL, anything else serves MCP
else if (cmd === "daemon") await import("./main.ts");
else if (cmd === "doctor") process.exit(await (await import("./doctor.ts")).doctor());
else {
  console.error("usage: pairdraw <mcp | daemon | open <file.drawio> | doctor>");
  process.exit(2);
}
