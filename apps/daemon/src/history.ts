import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Version history of each diagram: a full copy of the file after every save, who saved it and why.
// Kept per canonical path under <home>/history/<hash>/ (owner-only, outside the user's repository):
// index.json lists the versions, <v>.xml holds each one. The oldest versions are pruned past max.
export type Author = "disk" | "agent" | "tab" | "external" | "restore";
export type Version = { v: number; at: number; author: Author; client?: string; summary: string; bytes: number; sha: string };

export function createHistory(dir: string, max = 200) {
  const folder = (file: string) => join(dir, createHash("sha256").update(file).digest("hex").slice(0, 32));
  const cache = new Map<string, Version[]>();

  function list(file: string): Version[] {
    let vs = cache.get(file);
    if (!vs) {
      try {
        const idx = JSON.parse(readFileSync(join(folder(file), "index.json"), "utf8"));
        vs = idx?.file === file && Array.isArray(idx.versions) ? idx.versions.filter((v: any) => Number.isInteger(v?.v) && typeof v.sha === "string") : [];
      } catch {
        vs = [];
      }
      cache.set(file, vs!);
    }
    return vs!;
  }

  function writeIndex(file: string, vs: Version[]) {
    const f = join(folder(file), "index.json");
    writeFileSync(`${f}.tmp`, JSON.stringify({ file, versions: vs }), { mode: 0o600 });
    renameSync(`${f}.tmp`, f);
  }

  // Adds a version unless the text equals the latest one. Returns the new version, or null when nothing changed.
  function record(file: string, text: string, meta: { author: Author; client?: string; summary: string }): Version | null {
    const vs = list(file);
    const sha = createHash("sha256").update(text).digest("hex");
    if (vs.length > 0 && vs[vs.length - 1].sha === sha) return null;
    mkdirSync(folder(file), { recursive: true, mode: 0o700 });
    const v: Version = { v: (vs[vs.length - 1]?.v ?? 0) + 1, at: Date.now(), author: meta.author, summary: meta.summary.slice(0, 200), bytes: Buffer.byteLength(text), sha };
    if (meta.client) v.client = meta.client.slice(0, 64);
    writeFileSync(join(folder(file), `${v.v}.xml`), text, { mode: 0o600 });
    vs.push(v);
    while (vs.length > max) {
      const old = vs.shift()!;
      try { unlinkSync(join(folder(file), `${old.v}.xml`)); } catch {}
    }
    writeIndex(file, vs);
    return v;
  }

  function text(file: string, v: number): string {
    if (!list(file).some((x) => x.v === v)) throw new Error(`no version ${v} of ${file}`);
    return readFileSync(join(folder(file), `${v}.xml`), "utf8");
  }

  // Every file with a history: its first version (when and by whom it appeared) and its last one (when it last changed).
  const known = new Map<string, string>(); // folder name -> file, filled lazily from each index.json
  function files(): { file: string; first: Version; last: Version }[] {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return [];
    }
    const out: { file: string; first: Version; last: Version }[] = [];
    for (const name of names) {
      let file = known.get(name);
      if (file === undefined) {
        try {
          const f = JSON.parse(readFileSync(join(dir, name, "index.json"), "utf8"))?.file;
          if (typeof f !== "string") continue;
          file = f;
          known.set(name, f);
        } catch {
          continue;
        }
      }
      const vs = list(file);
      if (vs.length) out.push({ file, first: vs[0], last: vs[vs.length - 1] });
    }
    return out;
  }

  return { list, record, text, files, latest: (file: string) => list(file).at(-1) ?? null };
}
export type History = ReturnType<typeof createHistory>;
