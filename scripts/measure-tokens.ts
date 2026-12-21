// Token cost of reading and editing a diagram: Pairdraw's compact spec and patch versus the raw .drawio XML.
// Counts with the real tokenizer through `claude -p` (usage of one call, minus a baseline call with the same flags).
//   tsx scripts/measure-tokens.ts <out-dir> <file.drawio>...      (each file needs a node to hang the sample edit on)
// Writes <out-dir>/tokens.json and prints a markdown table. Costs a few `claude -p` calls on the logged-in account.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";
import { createEngine } from "../apps/daemon/src/engine.ts";

const [out, ...files] = process.argv.slice(2);
if (!out || files.length === 0) throw new Error("usage: measure-tokens.ts <out-dir> <file.drawio>...");
mkdirSync(out, { recursive: true });
const RUNS = 2;

function claudeTokens(text: string): { tokens: number; model: string } {
  const raw = execFileSync(
    "claude",
    ["-p", "--output-format", "json", "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence", "Reply with the single word OK."],
    { input: text, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, cwd: tmpdir() },
  );
  const r = JSON.parse(raw);
  const u = r.usage;
  return { tokens: u.input_tokens + u.cache_creation_input_tokens + u.cache_read_input_tokens, model: Object.keys(r.modelUsage ?? {})[0] ?? "?" };
}

const cache = new Map<string, number[]>();
let model = "";
let base: number[] = [];
function count(text: string): { min: number; max: number } {
  let runs = cache.get(text);
  if (!runs) {
    runs = [];
    for (let i = 0; i < RUNS; i++) {
      const r = claudeTokens(text);
      model = r.model;
      runs.push(r.tokens - base[i]);
    }
    cache.set(text, runs);
  }
  return { min: Math.min(...runs), max: Math.max(...runs) };
}

base = Array.from({ length: RUNS }, () => claudeTokens("x").tokens);

const engine = await createEngine({ port: 0 });
const work = mkdtempSync(join(tmpdir(), "pairdraw-tokens-"));
const rows: any[] = [];
try {
  for (const src of files) {
    const file = join(work, basename(src));
    copyFileSync(src, file);
    const xml = readFileSync(file, "utf8");
    const spec = JSON.stringify(await engine.getSpec(file), null, 2); // what get_diagram returned before it went compact
    const page = (await engine.getSpec(file)).pages[0];
    const anchor = page.nodes.find((n) => !n.parent) ?? page.nodes[0];
    // A typical small edit: add a cache node next to an existing one, connect it, rename the existing one.
    const patch = {
      file,
      ops: [
        { op: "addNode", id: "cache", label: "Redis cache", shape: "cylinder" },
        { op: "addEdge", id: "cache-edge", source: anchor.id, target: "cache", label: "reads" },
        { op: "update", id: anchor.id, label: `${anchor.label} (cached)` },
      ],
    };
    const res = await engine.applyPatch(patch as any);
    if (!res.ok) throw new Error(`sample edit failed on ${src}: ${res.error}`);
    const after = readFileSync(file, "utf8"); // what a raw-XML agent has to write back
    const row = {
      file: basename(src),
      nodes: page.nodes.length,
      edges: page.edges.length,
      chars: { xml: xml.length, spec: spec.length, patch: JSON.stringify(patch).length, xmlAfter: after.length },
      read: { xml: count(xml), spec: count(spec), specCompact: count(JSON.stringify(JSON.parse(spec))) },
      edit: { xml: count(after), patch: count(JSON.stringify(patch)) },
    };
    rows.push(row);
    console.error(`${row.file}: read xml ${row.read.xml.min} / spec ${row.read.spec.min}, edit xml ${row.edit.xml.min} / patch ${row.edit.patch.min}`);
  }
} finally {
  await engine.close();
}

writeFileSync(join(out, "tokens.json"), JSON.stringify({ model, runs: RUNS, baseline: base, rows }, null, 2) + "\n");
const fmt = (r: { min: number; max: number }) => (r.min === r.max ? String(r.min) : `${r.min} to ${r.max}`);
const ratio = (a: { min: number }, b: { min: number }) => (a.min / b.min).toFixed(1) + "x";
console.log(`Model: ${model}, ${RUNS} runs each, baseline ${base.join(", ")} tokens subtracted.\n`);
console.log("| Diagram | Nodes | Edges | Read: XML | Read: spec, indented | Saving | Read: spec, compact | Saving | Edit: XML rewrite | Edit: patch | Saving |");
console.log("|---|---|---|---|---|---|---|---|---|---|---|");
for (const r of rows) {
  console.log(`| ${r.file} | ${r.nodes} | ${r.edges} | ${fmt(r.read.xml)} | ${fmt(r.read.spec)} | ${ratio(r.read.xml, r.read.spec)} | ${fmt(r.read.specCompact)} | ${ratio(r.read.xml, r.read.specCompact)} | ${fmt(r.edit.xml)} | ${fmt(r.edit.patch)} | ${ratio(r.edit.xml, r.edit.patch)} |`);
}
