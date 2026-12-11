import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { inflateRawSync } from "node:zlib";
import { BUNDLED, DEV_WEBAPP } from "../../web/src/assets.ts";

// The drawio release this build was tested with. Upgrading drawio means changing all three values (see docs/plan.md section 9).
export const DRAWIO_VERSION = "32.8.3";
export const DRAWIO_URL = `https://github.com/jgraph/drawio/releases/download/v${DRAWIO_VERSION}/draw.war`;
export const DRAWIO_SHA256 = "2aaaa5f736f2db4ab25c24ded49869d00a631856bc7f54bb23a22478fbf65470";
const DRAWIO_BYTES = 54_537_157;

export class DrawioError extends Error {}

export function dataDir(): string {
  return process.env.DIAGENT_DATA ?? process.env.DIAGENT_HOME ?? join(homedir(), ".diagent");
}
export const drawioDir = (data = dataDir()) => join(data, "drawio", DRAWIO_VERSION);

// DIAGENT_DRAWIO_DIR may name the drawio checkout (vendor/drawio) or the webapp folder itself.
export function webappOf(dir: string): string | null {
  for (const d of [join(dir, "src/main/webapp"), dir]) if (existsSync(join(d, "index.html"))) return d;
  return null;
}

export const isReady = (dest: string) => existsSync(join(dest, "js/app.min.js")) && existsSync(join(dest, "index.html"));

// Minimal zip reader (stored and deflate entries). Node has no zip support and unzip is not on every Linux.
export function extractWebapp(zipFile: string, outDir: string): number {
  const buf = readFileSync(zipFile);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new DrawioError("draw.war is not a zip file");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const root = resolve(outDir) + sep;
  let files = 0;
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new DrawioError("draw.war has a corrupt directory");
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    // Only the webapp is needed: skip the Java servlet part and directories.
    if (name.endsWith("/") || name.startsWith("WEB-INF/") || name.startsWith("META-INF/")) continue;
    const target = resolve(outDir, name);
    if (name.includes("\\") || !target.startsWith(root)) throw new DrawioError(`draw.war has an unsafe path: ${name}`);
    const dataStart = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(dataStart, dataStart + csize);
    const out = method === 0 ? raw : method === 8 ? inflateRawSync(raw) : null;
    if (!out) throw new DrawioError(`draw.war uses an unsupported zip method for ${name}`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, out);
    files++;
  }
  return files;
}

async function download(url: string, file: string, expectedSha: string, onProgress: (msg: string) => void): Promise<void> {
  const ctl = new AbortController();
  let stall: NodeJS.Timeout | undefined;
  const arm = () => { clearTimeout(stall); stall = setTimeout(() => ctl.abort(), 30_000); };
  arm();
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok || !res.body) throw new DrawioError(`HTTP ${res.status} from ${url}`);
    const total = Number(res.headers.get("content-length")) || DRAWIO_BYTES;
    const hash = createHash("sha256");
    const out = createWriteStream(file);
    let got = 0, lastReport = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      arm();
      hash.update(chunk);
      if (!out.write(chunk)) await new Promise((r) => out.once("drain", r));
      got += chunk.length;
      if (Date.now() - lastReport > 1000) {
        lastReport = Date.now();
        onProgress(`downloading draw.io ${DRAWIO_VERSION}: ${(got / 1e6).toFixed(0)} of ${(total / 1e6).toFixed(0)} MB (${Math.min(99, Math.floor((got / total) * 100))}%)`);
      }
    }
    await new Promise<void>((ok, bad) => out.end((e: Error | null | undefined) => (e ? bad(e) : ok())));
    const sha = hash.digest("hex");
    if (sha !== expectedSha) throw new DrawioError(`sha256 mismatch for ${url}: expected ${expectedSha}, got ${sha}. The file was discarded.`);
  } finally {
    clearTimeout(stall);
  }
}

const pidAlive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e: any) { return e?.code === "EPERM"; } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Downloads and unpacks the pinned drawio release into <dest>. Safe for concurrent callers (mkdir lock) and
// atomic: the folder appears under its final name only when complete.
export async function installDrawio(dest: string, onProgress: (msg: string) => void = () => {}): Promise<void> {
  if (isReady(dest)) return;
  const base = dirname(dest);
  mkdirSync(base, { recursive: true });
  const lock = join(base, `.lock-${DRAWIO_VERSION}`);
  for (;;) {
    try {
      mkdirSync(lock);
      writeFileSync(join(lock, "pid"), String(process.pid));
      break;
    } catch (e: any) {
      if (e?.code !== "EEXIST") throw e;
      let holder = 0;
      try { holder = Number(readFileSync(join(lock, "pid"), "utf8")); } catch {}
      const age = (() => { try { return Date.now() - statSync(lock).mtimeMs; } catch { return 0; } })();
      if ((holder && !pidAlive(holder)) || age > 15 * 60_000) { rmSync(lock, { recursive: true, force: true }); continue; }
      onProgress(`waiting for another process to finish downloading draw.io ${DRAWIO_VERSION}`);
      await sleep(500);
      if (isReady(dest)) return;
    }
  }
  const tmp = join(base, `.tmp-${DRAWIO_VERSION}-${process.pid}`);
  try {
    if (isReady(dest)) return;
    rmSync(tmp, { recursive: true, force: true });
    mkdirSync(tmp, { recursive: true });
    const url = process.env.DIAGENT_DRAWIO_URL ?? DRAWIO_URL;
    const sha = process.env.DIAGENT_DRAWIO_SHA256 ?? DRAWIO_SHA256;
    onProgress(`downloading draw.io ${DRAWIO_VERSION} (about 55 MB, first run only)`);
    try {
      await download(url, join(tmp, "draw.war"), sha, onProgress);
    } catch (e: any) {
      if (e instanceof DrawioError) throw e;
      const why = e?.name === "AbortError" ? "the connection stalled for 30 seconds" : (e?.cause?.code ?? e?.cause?.errors?.[0]?.code ?? e?.message ?? String(e));
      throw new DrawioError(
        `Cannot download draw.io ${DRAWIO_VERSION} from ${url} (${why}). Diagent needs it once, on first run. ` +
          `Check your internet connection and try again. Offline: download that file elsewhere, unzip it, and set DIAGENT_DRAWIO_DIR to the unzipped folder.`,
      );
    }
    onProgress(`unpacking draw.io ${DRAWIO_VERSION}`);
    const webapp = join(tmp, "webapp");
    extractWebapp(join(tmp, "draw.war"), webapp);
    if (!isReady(webapp)) throw new DrawioError("draw.war has no webapp (index.html or js/app.min.js is missing)");
    rmSync(dest, { recursive: true, force: true }); // an incomplete leftover, never a ready install
    renameSync(webapp, dest);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
    rmSync(lock, { recursive: true, force: true });
  }
}

// Folder to serve drawio from: DIAGENT_DRAWIO_DIR, else vendor/drawio when running from the repo, else the pinned download.
export async function resolveDrawio(onProgress?: (msg: string) => void): Promise<string> {
  const env = process.env.DIAGENT_DRAWIO_DIR;
  if (env) {
    const dir = webappOf(resolve(env));
    if (!dir) throw new DrawioError(`DIAGENT_DRAWIO_DIR=${env} has no index.html (neither in it nor in src/main/webapp)`);
    return dir;
  }
  if (!BUNDLED) return DEV_WEBAPP;
  const dest = drawioDir();
  await installDrawio(dest, onProgress);
  return dest;
}
