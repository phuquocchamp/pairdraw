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
  // client is the MCP client's own name from initialize; the daemon shows it in the activity log
  const call = (method: string, params: object) => daemon.call(method, { ...params, session, client: server.server.getClientVersion()?.name });

  server.registerTool(
    "get_diagram",
    { description: "Return the compact spec (nodes, edges, pages) of a diagram.", inputSchema: { file: File } },
    async ({ file }) => text(await call("getSpec", { file })),
  );
  server.registerTool(
    "patch_diagram",
    { description: "Apply structured patch ops to a diagram. Returns the applied count and notes about how the patch was applied.", inputSchema: Patch.shape },
    async (args) => {
      const res = await call("patch", args);
      return text(res, !res.ok);
    },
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
    "add_note",
    {
      description:
        "Show a short note to the user in the tab editor's notes panel, optionally tied to cell ids (clicking the note selects them). Plain text only, at most 500 characters.",
      inputSchema: {
        file: EditorFile,
        text: z.string().trim().min(1).max(500).describe("plain text, never rendered as HTML"),
        ids: z.array(z.string().min(1)).max(100).optional().describe("cell ids the note is about"),
        level: z.enum(["info", "warning"]).optional(),
      },
    },
    async (args) => text(await call("addNote", args)),
  );
  server.registerTool(
    "clear_notes",
    { description: "Remove all notes of a diagram from the tab editor's notes panel.", inputSchema: { file: EditorFile } },
    async ({ file }) => text(await call("clearNotes", { file })),
  );
  server.registerTool(
    "open_in_editor",
    {
      description:
        "Return a one-time URL that opens the diagram in the Diagent tab editor with live sync. The link works once and expires in 2 minutes. Give it to the user; do not open it yourself.",
      inputSchema: { file: EditorFile },
    },
    async ({ file }) => text(await call("openUrl", { file })),
  );
  return server;
}
