import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createMcpServer, DaemonClient } from "./index.ts";

const daemon = new DaemonClient();
void daemon.call("ping", {}).catch(() => {}); // connect or auto-start the daemon now; tool calls retry on failure
const server = createMcpServer(daemon);
await server.connect(new StdioServerTransport());
process.stdin.on("close", () => {
  daemon.close();
  process.exit(0);
});
