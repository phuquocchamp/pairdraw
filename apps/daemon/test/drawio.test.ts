import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DrawioError, extractWebapp, installDrawio, isReady } from "../src/drawio.ts";

// Smallest zip writer that the extractor must read: stored or deflated entries, no zip64.
function zip(entries: Record<string, string>, method: 0 | 8 = 8): Buffer {
  const local: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const raw = Buffer.from(text), data = method === 8 ? deflateRawSync(raw) : raw, n = Buffer.from(name);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(method, 8);
    h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(method, 10);
    c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(offset, 42);
    local.push(h, n, data); central.push(c, n);
    offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, end]);
}

const WAR = zip({
  "index.html": "<html>drawio</html>",
  "js/app.min.js": "var a=1;",
  "WEB-INF/web.xml": "<web-app/>",
  "META-INF/MANIFEST.MF": "x",
  "img/logo.png": "png",
});
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

let dir: string, server: Server, url: string, body: Buffer;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "dgd-"));
  body = WAR;
  server = createServer((_, res) => res.end(body));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${(server.address() as any).port}/draw.war`;
  process.env.PAIRDRAW_DRAWIO_URL = url;
  process.env.PAIRDRAW_DRAWIO_SHA256 = sha(WAR);
});
afterEach(async () => {
  delete process.env.PAIRDRAW_DRAWIO_URL;
  delete process.env.PAIRDRAW_DRAWIO_SHA256;
  await new Promise((r) => server.close(r));
  rmSync(dir, { recursive: true, force: true });
});

describe("drawio download", () => {
  it("downloads, verifies, unpacks only the webapp and leaves no lock or temp folder", async () => {
    const dest = join(dir, "drawio", "32.8.3");
    const msgs: string[] = [];
    await installDrawio(dest, (m) => msgs.push(m));
    expect(isReady(dest)).toBe(true);
    expect(readFileSync(join(dest, "img/logo.png"), "utf8")).toBe("png");
    expect(existsSync(join(dest, "WEB-INF"))).toBe(false);
    expect(existsSync(join(dest, "META-INF"))).toBe(false);
    expect(readdirSync(join(dir, "drawio"))).toEqual(["32.8.3"]);
    expect(msgs.some((m) => /downloading draw\.io/.test(m))).toBe(true);
    const again: string[] = [];
    await installDrawio(dest, (m) => again.push(m)); // already there: no download
    expect(again).toEqual([]);
  });

  it("two concurrent installs download once and both succeed", async () => {
    let hits = 0;
    server.removeAllListeners("request");
    server.on("request", (_, res) => { hits++; setTimeout(() => res.end(body), 200); });
    const dest = join(dir, "drawio", "32.8.3");
    await Promise.all([installDrawio(dest), installDrawio(dest)]);
    expect(isReady(dest)).toBe(true);
    expect(hits).toBe(1);
  });

  it("a wrong sha256 is refused and nothing is installed", async () => {
    process.env.PAIRDRAW_DRAWIO_SHA256 = "0".repeat(64);
    const dest = join(dir, "drawio", "32.8.3");
    await expect(installDrawio(dest)).rejects.toThrow(/sha256 mismatch/);
    expect(existsSync(dest)).toBe(false);
    expect(readdirSync(join(dir, "drawio"))).toEqual([]);
  });

  it("offline gives an actionable message", async () => {
    process.env.PAIRDRAW_DRAWIO_URL = "http://127.0.0.1:1/draw.war";
    const err = await installDrawio(join(dir, "drawio", "32.8.3")).catch((e) => e);
    expect(err).toBeInstanceOf(DrawioError);
    expect(err.message).toMatch(/Cannot download draw\.io 32\.8\.3.*PAIRDRAW_DRAWIO_DIR/);
  });

  it("an HTTP error is reported with its status", async () => {
    server.removeAllListeners("request");
    server.on("request", (_, res) => res.writeHead(404).end());
    await expect(installDrawio(join(dir, "drawio", "32.8.3"))).rejects.toThrow(/HTTP 404/);
  });
});

describe("extractWebapp", () => {
  it("reads stored entries too", () => {
    const f = join(dir, "s.zip");
    writeFileSync(f, zip({ "index.html": "a", "js/app.min.js": "b" }, 0));
    expect(extractWebapp(f, join(dir, "out"))).toBe(2);
    expect(readFileSync(join(dir, "out/js/app.min.js"), "utf8")).toBe("b");
  });

  it("refuses a path that leaves the target folder", () => {
    const f = join(dir, "evil.zip");
    writeFileSync(f, zip({ "../evil.txt": "x" }));
    expect(() => extractWebapp(f, join(dir, "out"))).toThrow(/unsafe path/);
    expect(existsSync(join(dir, "evil.txt"))).toBe(false);
  });

  it("refuses a file that is not a zip", () => {
    const f = join(dir, "x.zip");
    writeFileSync(f, "not a zip at all, long enough to scan for an end record............");
    expect(() => extractWebapp(f, join(dir, "out"))).toThrow(/not a zip/);
  });
});
