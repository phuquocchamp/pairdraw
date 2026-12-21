import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Engine } from "../src/engine.ts";

let engine: Engine;
const dir = mkdtempSync(join(tmpdir(), "pairdraw-g2-"));
const peek = (e: Engine) => e as unknown as { pages: Map<string, unknown>; context: { pages(): unknown[] }; server: { address(): { address: string; port: number } } };

// Raw request so the path and Host header are sent exactly as given.
function raw(port: number, path: string, host = `127.0.0.1:${port}`, method = "GET"): Promise<number> {
  return new Promise((res, rej) => {
    const r = request({ host: "127.0.0.1", port, path, method, headers: { host } }, (rs) => {
      rs.resume();
      res(rs.statusCode ?? 0);
    });
    r.on("error", rej);
    r.end();
  });
}

const pngSize = (b: Buffer) => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20) });

beforeAll(async () => { engine = new Engine({ port: 0 }); await engine.start(); }, 60000);
afterAll(async () => { await engine.close(); });

describe("engine static server", () => {
  it("binds 127.0.0.1 on a free port when given port 0", () => {
    const a = peek(engine).server.address();
    expect(a.address).toBe("127.0.0.1");
    expect(engine.port).toBe(a.port);
    expect(engine.port).not.toBe(0);
  });

  it("a malformed URL gets 400 and the server survives", async () => {
    expect(await raw(engine.port, "/%")).toBe(400);
    expect(await raw(engine.port, "/%E0%A4%A")).toBe(400);
    expect(await raw(engine.port, "/index.html")).toBe(200);
  });

  it("a foreign Host header is refused (DNS rebinding)", async () => {
    expect(await raw(engine.port, "/index.html", "evil.example")).toBe(403);
    expect(await raw(engine.port, "/index.html", `evil.example:${engine.port}`)).toBe(403);
    expect(await raw(engine.port, "/index.html", `localhost:${engine.port}`)).toBe(200);
  });

  it("only serves files under the webapp root, and only GET or HEAD", async () => {
    expect(await raw(engine.port, "/../../../package.json")).toBe(404);
    expect(await raw(engine.port, "/..%2f..%2f..%2fpackage.json")).toBe(404);
    expect(await raw(engine.port, "/%2e%2e/%2e%2e/%2e%2e/package.json")).toBe(404);
    expect(await raw(engine.port, "/index.html", undefined, "POST")).toBe(405);
  });
});

describe("engine pages", () => {
  it("a failed open leaves no page behind", async () => {
    const before = peek(engine).context.pages().length;
    const bad = join(dir, "bad.drawio");
    writeFileSync(bad, "<mxfile><diagram><not xml at all");
    await expect(engine.getSpec(bad)).rejects.toThrow();
    expect(peek(engine).pages.has(bad)).toBe(false);
    expect(peek(engine).context.pages().length).toBe(before);
  });

  it("concurrent screenshots of different files each render their own diagram", async () => {
    const a = join(dir, "wide.drawio");
    const b = join(dir, "tall.drawio");
    await engine.applyPatch({ file: a, ops: [{ op: "addNode", id: "a", label: "A", geometry: { x: 0, y: 0, w: 400, h: 40 } }] });
    await engine.applyPatch({ file: b, ops: [{ op: "addNode", id: "b", label: "B", geometry: { x: 0, y: 0, w: 40, h: 300 } }] });
    const [sa0, sb0] = [pngSize(await engine.screenshot(a)), pngSize(await engine.screenshot(b))];
    expect(sa0).not.toEqual(sb0);
    for (let i = 0; i < 5; i++) {
      const [pa, pb] = await Promise.all([engine.screenshot(a), engine.screenshot(b)]);
      expect(pngSize(pa)).toEqual(sa0);
      expect(pngSize(pb)).toEqual(sb0);
    }
  });
});
