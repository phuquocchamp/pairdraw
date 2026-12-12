import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMcpServer, DaemonClient } from "../../../packages/mcp/src/index.ts";
import { startLive, tmpDir } from "./live-helpers.ts";

const EVIDENCE = fileURLToPath(new URL("../../../evidence/I3-search-shapes/", import.meta.url));
const dir = realpathSync(tmpDir("shp"));
let live: Awaited<ReturnType<typeof startLive>>;
let mcp: Client;
beforeAll(async () => {
  live = await startLive(4834);
  const server = createMcpServer(new DaemonClient({ home: live.home }), "shp-session");
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  mcp = new Client({ name: "shp-test", version: "0" });
  await mcp.connect(a);
});
afterAll(async () => {
  await live?.stop();
});

const search = async (query: string, limit?: number) => {
  const r: any = await mcp.callTool({ name: "search_shapes", arguments: { query, ...(limit ? { limit } : {}) } });
  if (r.isError) throw new Error(r.content[0].text);
  return JSON.parse(r.content[0].text).results as { title: string; style: Record<string, string>; w: number; h: number }[];
};
const log: string[] = [];

describe("search_shapes", () => {
  it("finds AWS, Kubernetes, GCP, Azure and basic shapes offline, with exact styles", async () => {
    for (const [q, want] of [
      ["lambda", /aws4\.lambda/],
      ["s3", /aws4\.s3|aws4\.simple_storage_service/],
      ["kubernetes pod", /kubernetes|pod/i],
      ["gcp cloud sql", /gcp/i],
      ["azure functions", /azure|function/i],
      ["cylinder", /cylinder/],
    ] as const) {
      const r = await search(q, 5);
      writeFileSync(join(EVIDENCE, "queries.txt"), log.join("\n") + "\n");
      log.push(`${q}: ${r.map((x) => `${x.title} [${Object.entries(x.style).filter(([k]) => /shape|resIcon|image/.test(k)).map(([k, v]) => `${k}=${v}`).join(" ")}] ${x.w}x${x.h}`).join(" | ")}`);
      expect(r.length, q).toBeGreaterThan(0);
      expect(r.length).toBeLessThanOrEqual(5);
      expect(r.some((x) => want.test(JSON.stringify(x.style))), `${q}: ${JSON.stringify(r)}`).toBe(true);
      for (const x of r) {
        expect(x.w).toBeGreaterThan(0);
        for (const [k, v] of Object.entries(x.style)) {
          expect(k).not.toMatch(/[;=]/);
          expect(v).not.toContain(";");
        }
      }
    }
    // drawio falls back to a phonetic (soundex) match, so even nonsense returns shapes; the limit still holds.
    expect((await search("qzxqzxqzx", 3)).length).toBeLessThanOrEqual(3);
    writeFileSync(join(EVIDENCE, "queries.txt"), log.join("\n") + "\n");
  });

  it("a result goes into addNode as it is and renders as the icon", async () => {
    const [lambda] = (await search("lambda")).filter((x) => /aws4\.lambda/.test(JSON.stringify(x.style)));
    const [cyl] = await search("cylinder", 1);
    const [ell] = await search("ellipse", 1);
    expect(Object.keys(ell.style)).not.toContain("ellipse"); // named style spelled out
    const file = join(dir, "icons.drawio");
    const r: any = await mcp.callTool({
      name: "patch_diagram",
      arguments: {
        file,
        ops: [
          { op: "addNode", id: "fn", label: "Handler", style: lambda.style, geometry: { x: 40, y: 40, w: lambda.w, h: lambda.h } },
          { op: "addNode", id: "db", label: "Orders", style: cyl.style, geometry: { x: 200, y: 40, w: cyl.w, h: cyl.h } },
          { op: "addNode", id: "e", label: "Ellipse", style: ell.style, geometry: { x: 360, y: 40, w: ell.w, h: ell.h } },
          { op: "addEdge", id: "e1", source: "fn", target: "db" },
        ],
      },
    });
    expect(r.isError).toBeFalsy();
    const xml = readFileSync(file, "utf8");
    expect(xml).toMatch(/aws4\.lambda/);
    const shot: any = await mcp.callTool({ name: "screenshot", arguments: { file } });
    writeFileSync(join(EVIDENCE, "icons.png"), Buffer.from(shot.content[0].data, "base64"));
    const spec = JSON.parse(((await mcp.callTool({ name: "get_diagram", arguments: { file } })) as any).content[0].text);
    expect(spec.pages[0].nodes.find((n: any) => n.id === "e").shape).toBe("ellipse");
  });
});
