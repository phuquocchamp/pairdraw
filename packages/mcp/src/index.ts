import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { isAbsolute } from "node:path";
import { z } from "zod";
import { Patch } from "@diagent/spec";
import { DaemonClient } from "./client.ts";

export { DaemonClient } from "./client.ts";

const File = z.string().describe("absolute path of the .drawio file");
const EditorFile = z
  .string()
  .refine((f) => isAbsolute(f) && /\.(drawio|dio)$/i.test(f), "must be an absolute path ending in .drawio or .dio")
  .describe("absolute path of the .drawio file");

const text = (v: unknown, isError = false) => ({
  content: [{ type: "text" as const, text: JSON.stringify(v, null, 2) }],
  ...(isError ? { isError: true } : {}),
});

export function createMcpServer(daemon: DaemonClient, session = process.env.DIAGENT_SESSION ?? process.env.CLAUDE_SESSION_ID): McpServer {
  const server = new McpServer({ name: "diagent", version: "0.0.0" });
  const call = (method: string, params: object) => daemon.call(method, { ...params, session });

  server.registerTool(
    "get_diagram",
    { description: "Return the compact spec (nodes, edges, pages) of a diagram.", inputSchema: { file: File } },
    async ({ file }) => text(await call("getSpec", { file })),
  );
  server.registerTool(
    "patch_diagram",
    { description: "Apply structured patch ops to a diagram. Returns applied count and lint issues.", inputSchema: Patch.shape },
    async (args) => {
      const res = await call("patch", args);
      return text(res, !res.ok);
    },
  );
  server.registerTool(
    "check_diagram",
    { description: "Lint a diagram and return issues.", inputSchema: { file: File } },
    async ({ file }) => text(await call("lint", { file })),
  );
  server.registerTool(
    "screenshot",
    { description: "Render a diagram as a PNG image.", inputSchema: { file: File } },
    async ({ file }) => {
      const { png } = await call("screenshot", { file });
      return { content: [{ type: "image" as const, data: png, mimeType: "image/png" }] };
    },
  );
  server.registerTool(
    "open_in_editor",
    {
      description:
        "Return a one-time URL that opens the diagram in the Diagent tab editor with live sync. The link works once and expires in 2 minutes. Give it to the user; do not open it yourself.",
      inputSchema: { file: EditorFile },
    },
    async ({ file }) => text(await daemon.call("openUrl", { file })),
  );
  return server;
}
