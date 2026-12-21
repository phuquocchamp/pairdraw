import { copyFileSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMcpServer, DaemonClient } from "../../../packages/mcp/src/index.ts";
import { startLive, tmpDir } from "./live-helpers.ts";

const EVIDENCE = fileURLToPath(new URL("../../../evidence/I1-selection-export/", import.meta.url));
mkdirSync(EVIDENCE, { recursive: true });
const dir = realpathSync(tmpDir("exp"));
let live: Awaited<ReturnType<typeof startLive>>;
let mcp: Client;
beforeAll(async () => {
  live = await startLive(4831);
  const server = createMcpServer(new DaemonClient({ home: live.home }), "exp-session");
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  mcp = new Client({ name: "exp-test", version: "0" });
  await mcp.connect(a);
});
afterAll(async () => {
  await live?.stop();
});

const node = (id: string, label: string, x: number, y: number) =>
  `<mxCell id="${id}" value="${label}" style="rounded=1;whiteSpace=wrap;html=1;" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="120" height="60" as="geometry"/></mxCell>`;
const page = (id: string, cells: string) =>
  `<diagram id="${id}" name="${id}"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel></diagram>`;
const DOC = `<mxfile>${page("p1", node("a", "Alpha", 0, 0) + node("b", "Beta", 200, 0))}${page("p2", node("c", "Second page only", 0, 0))}</mxfile>`;
const call = async (args: Record<string, unknown>) => {
  const r: any = await mcp.callTool({ name: "export_diagram", arguments: args });
  return { error: !!r.isError, body: r.isError ? r.content[0].text : JSON.parse(r.content[0].text) };
};
const pngSize = (b: Buffer) => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20) });

describe("export_diagram", () => {
  const file = join(dir, "ex.drawio");
  beforeAll(() => writeFileSync(file, DOC));

  it("svg next to the diagram by default, with the drawio file embedded", async () => {
    const { body } = await call({ file, format: "svg" });
    expect(body).toMatchObject({ out: join(dir, "ex.svg"), format: "svg" });
    const svg = readFileSync(body.out, "utf8");
    expect(body.bytes).toBe(Buffer.byteLength(svg));
    expect(svg).toMatch(/^<svg /);
    const content = /content="([^"]*)"/.exec(svg)![1];
    const drawn = svg.replace(content, "");
    expect(drawn).toContain(">Alpha<");
    expect(drawn).not.toContain("Second page only"); // only the first page is drawn
    expect(content).toContain("&lt;mxfile");
    expect(content).toContain("Second page only"); // the whole file, every page
    copyFileSync(body.out, join(EVIDENCE, "export.svg"));
  });

  it("png of a chosen page, and scale 2 doubles the pixels", async () => {
    const out1 = join(dir, "out", "p2.png");
    const r1 = await call({ file, format: "png", page: "p2", out: out1 });
    const b1 = readFileSync(out1);
    expect(r1.body.bytes).toBe(b1.length);
    expect(b1.subarray(1, 4).toString()).toBe("PNG");
    const out2 = join(dir, "out", "p2x2.png");
    await call({ file, format: "png", page: "p2", out: out2, scale: 2 });
    const s1 = pngSize(b1), s2 = pngSize(readFileSync(out2));
    expect(s2.w).toBe(s1.w * 2);
    expect(s2.h).toBe(s1.h * 2);
    expect(s1.w).toBeGreaterThan(120);
    copyFileSync(out2, join(EVIDENCE, "export-p2@2x.png"));
  });

  it("pdf is a one-page PDF with the page's text", async () => {
    const out = join(dir, "ex.pdf");
    const { body } = await call({ file, format: "pdf", out });
    const pdf = readFileSync(out);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(body.bytes).toBe(pdf.length);
    expect((pdf.toString("latin1").match(/\/Type\s*\/Page\b/g) ?? []).length).toBe(1);
    copyFileSync(out, join(EVIDENCE, "export.pdf"));
  });

  it("allPages writes one file per page, numbered in page order", async () => {
    const { error, body } = await call({ file, format: "svg", allPages: true });
    expect(error).toBe(false);
    expect(body.files.map((f: any) => [f.out, f.page, f.name])).toEqual([
      [join(dir, "ex-1.svg"), "p1", "p1"],
      [join(dir, "ex-2.svg"), "p2", "p2"],
    ]);
    expect(readFileSync(join(dir, "ex-1.svg"), "utf8")).toContain("Alpha");
    expect(readFileSync(join(dir, "ex-2.svg"), "utf8")).toContain("Second page only");
    expect(body.files[1].bytes).toBe(readFileSync(join(dir, "ex-2.svg")).length);
    expect((await call({ file, format: "png", allPages: true, page: "p1" })).body).toMatch(/not both/);
  });

  it("rejects a relative out, a wrong extension, an unknown page and a bad scale", async () => {
    expect((await call({ file, format: "svg", out: "x.svg" })).body).toMatch(/absolute/);
    expect((await call({ file, format: "png", out: join(dir, "x.svg") })).body).toMatch(/\.png/);
    expect((await call({ file, format: "png", page: "nope" })).body).toMatch(/unknown page/);
    expect((await call({ file, format: "png", scale: 9 })).error).toBe(true);
  });

  it("screenshot with labels draws every cell id on the image, same size as without", async () => {
    const aws = join(dir, "aws.drawio");
    copyFileSync(fileURLToPath(new URL("../../../evidence/I4-token-benchmark/fixtures/aws-invoice.drawio", import.meta.url)), aws);
    const shot = async (labels: boolean) => Buffer.from(((await mcp.callTool({ name: "screenshot", arguments: { file: aws, labels } })) as any).content[0].data, "base64");
    const plain = await shot(false), labelled = await shot(true);
    expect(pngSize(labelled)).toEqual(pngSize(plain));
    expect(labelled.equals(plain)).toBe(false);
    writeFileSync(join(EVIDENCE, "screenshot-labels.png"), labelled);
  });
});
