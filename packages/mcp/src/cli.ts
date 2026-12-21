import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { isAbsolute, resolve } from "node:path";
import { createMcpServer, DaemonClient } from "./index.ts";

// `cli.ts open <file>` prints the one-time editor URL (starts the daemon if needed) and exits. No browser is launched.
if (process.argv[2] === "open") {
  const arg = process.argv[3];
  if (!arg) {
    console.error("usage: cli.ts open <file.drawio>");
    process.exit(2);
  }
  const daemon = new DaemonClient({ checkBuild: true });
  try {
    const { url } = await daemon.call<{ url: string }>("openUrl", { file: isAbsolute(arg) ? arg : resolve(arg) });
    console.log(url);
    daemon.close();
    process.exit(0);
  } catch (e: any) {
    console.error(e?.message ?? String(e));
    process.exit(1);
  }
}

const daemon = new DaemonClient({ checkBuild: true });
void daemon.call("ping", {}).catch(() => {}); // connect or auto-start the daemon now; tool calls retry on failure
const server = createMcpServer(daemon);
await server.connect(new StdioServerTransport());
process.stdin.on("close", () => {
  daemon.close();
  process.exit(0);
});
