// Run: cd apps/daemon && npx tsx ../../evidence/T1-engine/measure.mts
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Engine } from "../../apps/daemon/src/engine.ts";

const out = dirname(fileURLToPath(import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "diagent-measure-"));
const file = join(dir, "m.drawio");
const pct = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.ceil(p * a.length) - 1)];

const t0 = performance.now();
const engine = new Engine(); // default port 4801
await engine.start();
const tLaunch = performance.now() - t0;
await engine.open(file);
const cold = performance.now() - t0;
console.log(`launch ${tLaunch.toFixed(0)} ms, cold start to editor ready ${cold.toFixed(0)} ms, port ${engine.port}`);

// 01: diagram built only through ops, then layout
await engine.applyPatch({ file, ops: [
  { op: "addNode", id: "user", label: "User", shape: "actor" },
  { op: "addNode", id: "cdn", label: "CDN", shape: "cloud" },
  { op: "addNode", id: "web", label: "Web App", shape: "rounded" },
  { op: "addNode", id: "api", label: "API Gateway", shape: "rect" },
  { op: "addNode", id: "auth", label: "Auth Service", shape: "rounded" },
  { op: "addNode", id: "orders", label: "Orders Service", shape: "rounded" },
  { op: "addNode", id: "queue", label: "Queue?", shape: "rhombus" },
  { op: "addNode", id: "db", label: "Orders DB", shape: "cylinder" },
  { op: "addNode", id: "note", label: "Rate limited", shape: "note" },
  { op: "addEdge", id: "e1", source: "user", target: "cdn", label: "https" },
  { op: "addEdge", id: "e2", source: "cdn", target: "web" },
  { op: "addEdge", id: "e3", source: "web", target: "api", label: "REST" },
  { op: "addEdge", id: "e4", source: "api", target: "auth" },
  { op: "addEdge", id: "e5", source: "api", target: "orders" },
  { op: "addEdge", id: "e6", source: "orders", target: "queue" },
  { op: "addEdge", id: "e7", source: "orders", target: "db", label: "SQL" },
  { op: "addEdge", id: "e8", source: "note", target: "api" },
  { op: "group", id: "backend", children: ["auth", "orders", "queue", "db"], label: "Backend" },
  { op: "layout", algorithm: "hierarchical" },
] });
writeFileSync(join(out, "01-diagram-after-ops.png"), await engine.screenshot(file));

// 02: pinned layout. Pinned nodes are red.
const pfile = join(dir, "pinned.drawio");
const red = { fillColor: "#f8cecc", strokeColor: "#b85450" };
await engine.applyPatch({ file: pfile, ops: [
  { op: "addNode", id: "root", label: "Root (pinned)", geometry: { x: 400, y: 260 }, style: red },
  { op: "addNode", id: "a", label: "A", geometry: { x: 0, y: 0 } },
  { op: "addNode", id: "b", label: "B (pinned)", geometry: { x: 700, y: 20 }, style: red },
  { op: "addNode", id: "c", label: "C", geometry: { x: 20, y: 500 } },
  { op: "addNode", id: "d", label: "D", geometry: { x: 300, y: 600 } },
  ...["a", "b", "c", "d"].map((id) => ({ op: "addEdge" as const, id: `e${id}`, source: "root", target: id })),
  { op: "pin", id: "root", pinned: true }, { op: "pin", id: "b", pinned: true },
] });
writeFileSync(join(out, "02-pinned-layout-before.png"), await engine.screenshot(pfile));
const g = async () => Object.fromEntries((await engine.getSpec(pfile)).pages[0].nodes.map((n) => [n.id, n.geometry && `${n.geometry.x},${n.geometry.y}`]));
const before = await g();
await engine.applyPatch({ file: pfile, ops: [{ op: "layout", algorithm: "hierarchical" }] });
const after = await g();
writeFileSync(join(out, "02-pinned-layout.png"), await engine.screenshot(pfile));
console.log("pinned before", JSON.stringify(before), "\npinned after ", JSON.stringify(after));

// latency: 50 small patches (add node + edge + relabel), with and without save
const lat: number[] = [], latSave: number[] = [];
await engine.applyPatch({ file, ops: [{ op: "addNode", id: "hub", label: "hub" }] });
for (let i = 0; i < 50; i++) {
  const s = performance.now();
  const r = await engine.applyPatch({ file, ops: [
    { op: "addNode", id: `n${i}`, label: `Node ${i}` }, { op: "addEdge", id: `x${i}`, source: "hub", target: `n${i}` },
    { op: "update", id: `n${i}`, label: `Renamed ${i}` },
  ] });
  lat.push(performance.now() - s);
  if (!r.ok) throw new Error(r.error);
}
for (let i = 0; i < 50; i++) {
  const s = performance.now();
  await engine.applyPatch({ file, ops: [{ op: "addNode", id: `s${i}`, label: `S ${i}` }] });
  await engine.save(file);
  latSave.push(performance.now() - s);
}
const f = (a: number[]) => `median ${pct(a, 0.5).toFixed(1)} ms, p95 ${pct(a, 0.95).toFixed(1)} ms, max ${Math.max(...a).toFixed(1)} ms`;
console.log("patch (3 ops) round trip:", f(lat));
console.log("patch (1 op) + save:", f(latSave));
console.log("blocked external requests:", JSON.stringify(engine.blockedRequests));
await engine.close();
