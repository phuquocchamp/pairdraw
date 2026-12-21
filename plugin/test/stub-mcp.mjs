import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const server = new McpServer({ name: "pairdraw", version: "0.0.1" });

server.registerTool(
  "patch_diagram",
  { description: "Apply patch ops to a diagram (stub: always returns one L0 error).", inputSchema: { file: z.string().optional(), ops: z.array(z.any()).optional() } },
  async () => ({
    content: [
      {
        type: "text",
        text: JSON.stringify({
          ok: true,
          applied: 1,
          issues: [
            { rule: "L0.dangling-edge", severity: "error", ids: ["e1"], message: "Edge e1 has no target", hint: "Set target on e1 or remove it" },
          ],
        }),
      },
    ],
  }),
);

await server.connect(new StdioServerTransport());
