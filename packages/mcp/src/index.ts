import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { isAbsolute } from "node:path";
import { z } from "zod";
import { PagesPatch, Patch } from "@pairdraw/spec";
import { DaemonClient } from "./client.ts";

export { DaemonClient } from "./client.ts";

const File = z.string().describe("absolute path of the .drawio file");
const EditorFile = z
  .string()
  .refine((f) => isAbsolute(f) && /\.(drawio|dio)$/i.test(f), "must be an absolute path ending in .drawio or .dio")
  .describe("absolute path of the .drawio file");

// Compact JSON: indentation costs about a third more tokens for the same spec (evidence/I4-token-benchmark).
const text = (v: unknown, isError = false) => ({
  content: [{ type: "text" as const, text: JSON.stringify(v) }],
  ...(isError ? { isError: true } : {}),
});

export function createMcpServer(daemon: DaemonClient, session = process.env.PAIRDRAW_SESSION ?? process.env.CLAUDE_SESSION_ID): McpServer {
  const server = new McpServer({ name: "pairdraw", version: "0.0.0" });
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
    "edit_pages",
    {
      description:
        "Add, rename, remove, duplicate or reorder the pages (the tabs at the bottom of the editor) of a diagram. All ops apply or none do. page and after take a page id or a unique page name. Returns every page in order with its id; pass that id to patch_diagram to draw on a new page.",
      inputSchema: PagesPatch.shape,
    },
    async (args) => {
      const res = await call("pages", args);
      return text(res, !res.ok);
    },
  );
  server.registerTool(
    "get_selection",
    {
      description:
        "Return what the user has selected in the open Pairdraw tab editor of a diagram: page id, cell ids and their spec entries. tabs is 0 when no editor tab is open; ids is empty when nothing is selected.",
      inputSchema: { file: File },
    },
    async ({ file }) => text(await call("getSelection", { file })),
  );
  server.registerTool(
    "screenshot",
    {
      description:
        "Render one page of a diagram as a PNG image (default: the first page). With labels, every cell's id is drawn on it (nodes at their top left corner, edges at their middle), so you can name the exact cell you see.",
      inputSchema: {
        file: File,
        page: z.string().optional().describe("page id or unique page name from get_diagram"),
        labels: z.boolean().optional().describe("draw cell ids on the image"),
      },
    },
    async ({ file, page, labels }) => {
      const { png } = await call("screenshot", { file, page, labels });
      return { content: [{ type: "image" as const, data: png, mimeType: "image/png" }] };
    },
  );
  server.registerTool(
    "export_diagram",
    {
      description:
        "Export one page of a diagram, or with allPages every page, to an SVG (editable: the drawio file is embedded), PNG or PDF file on disk. Returns the written path and its size; the file content is not returned.",
      inputSchema: {
        file: File,
        format: z.enum(["svg", "png", "pdf"]),
        out: z.string().optional().describe("absolute output path ending in the format's extension; default: next to the diagram"),
        page: z.string().optional().describe("page id or unique page name from get_diagram; default: the first page"),
        allPages: z.boolean().optional().describe("one file per page, numbered in page order (name-1.png, name-2.png...); not with page"),
        scale: z.number().min(1).max(4).optional().describe("PNG and PDF pixel scale, default 1"),
      },
    },
    async (args) => text(await call("export", args)),
  );
  server.registerTool(
    "get_requests",
    {
      description:
        "Requests the user typed on the canvas of the Pairdraw editor (Cmd/Ctrl+K), each with the cell ids that were selected. Returns the open ones and marks them taken (peek: true leaves them open). Without file, covers every diagram the daemon knows. Answer each with add_note and its request id when done.",
      inputSchema: { file: EditorFile.optional(), peek: z.boolean().optional() },
    },
    async (args) => text(await call("getRequests", args)),
  );
  server.registerTool(
    "list_versions",
    {
      description:
        "List the saved versions of a diagram, newest first: version number, time, who changed it (agent, tab = the user in the editor, external = another program, disk = as first found, restore) and a summary. A version is kept each time the file changes.",
      inputSchema: { file: EditorFile },
    },
    async ({ file }) => text(await call("listVersions", { file })),
  );
  server.registerTool(
    "diff_versions",
    {
      description:
        "Semantic diff between two versions of a diagram, by cell id: added, removed, changed (label, style, parent, ends, size, route) and moved cells per page, plus a one-line summary. to defaults to the latest version.",
      inputSchema: { file: EditorFile, from: z.number().int().min(1), to: z.number().int().min(1).optional() },
    },
    async (args) => text(await call("diffVersions", args)),
  );
  server.registerTool(
    "restore_version",
    {
      description:
        "Put an earlier version of a diagram back. The restore is itself a new version, so nothing is lost. Open editor tabs reload. Ask the user before restoring over their edits.",
      inputSchema: { file: EditorFile, version: z.number().int().min(1) },
    },
    async (args) => text(await call("restoreVersion", args)),
  );
  server.registerTool(
    "search_shapes",
    {
      description:
        "Search drawio's shape libraries (AWS, Azure, GCP, Kubernetes, network, UML, BPMN, basic shapes and more) by name, offline. Each result has a title, a style and a size: use them as they are in addNode (style, geometry.w and geometry.h) to get that exact icon.",
      inputSchema: {
        query: z.string().trim().min(1).max(200).describe('e.g. "lambda", "s3 bucket", "kubernetes pod", "database"'),
        limit: z.number().int().min(1).max(50).optional().describe("default 10"),
      },
    },
    async (args) => text(await call("searchShapes", args)),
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
        request: z.string().optional().describe("id of the canvas request this note answers (from get_requests); marks it done"),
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
        "Return a one-time URL that opens the diagram in the Pairdraw tab editor with live sync. The link works once and expires in 2 minutes. Give it to the user; do not open it yourself.",
      inputSchema: { file: EditorFile, page: z.string().optional().describe("page id or unique page name to show first; default: the first page") },
    },
    async ({ file, page }) => text(await call("openUrl", page === undefined ? { file } : { file, page })),
  );
  return server;
}
