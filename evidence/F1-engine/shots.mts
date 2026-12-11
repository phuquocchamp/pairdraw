// Run from apps/daemon: npx tsx ../../evidence/F1-engine/shots.mts
import { writeFileSync } from "node:fs";
import { Engine } from "../../apps/daemon/src/engine.ts";
import { LayoutAlgorithm } from "@diagent/spec";

const out = new URL(".", import.meta.url).pathname;
const e = new Engine({ port: 4801 });
await e.start();
const ids = ["root", "a", "b", "c", "d", "e", "f", "g", "h", "i"];
const edges: [string, string][] = [["root", "a"], ["root", "b"], ["root", "c"], ["a", "d"], ["a", "e"], ["b", "f"], ["c", "g"], ["c", "h"], ["h", "i"]];
const sample = [
  ...ids.map((id) => ({ op: "addNode" as const, id, label: id, shape: "rounded" as const })),
  ...edges.map(([s, t], k) => ({ op: "addEdge" as const, id: `e${k}`, source: s, target: t })),
];
for (const algorithm of LayoutAlgorithm.options) {
  const file = `${out}tmp-${algorithm}.drawio`;
  await e.applyPatch({ file, ops: [...sample, { op: "layout", algorithm }] });
  writeFileSync(`${out}layout-${algorithm}.png`, await e.screenshot(file));
}

// Pinned: p1/p2 sit where the layout would put others. The layout runs on the same sample.
{
  const file = `${out}tmp-pinned.drawio`;
  await e.applyPatch({ file, ops: [
    { op: "addNode", id: "p1", label: "PINNED 1", geometry: { x: 0, y: 0 }, style: { fillColor: "#ffe6cc", strokeColor: "#d79b00" } },
    { op: "addNode", id: "p2", label: "PINNED 2", geometry: { x: 140, y: 100 }, style: { fillColor: "#ffe6cc", strokeColor: "#d79b00" } },
    ...ids.map((id) => ({ op: "addNode" as const, id, label: id, shape: "rounded" as const })),
    ...edges.map(([s, t], k) => ({ op: "addEdge" as const, id: `e${k}`, source: s, target: t })),
    { op: "addEdge", id: "ep1", source: "p1", target: "root" }, { op: "addEdge", id: "ep2", source: "p2", target: "a" },
    { op: "pin", id: "p1", pinned: true }, { op: "pin", id: "p2", pinned: true },
    { op: "layout", algorithm: "verticalflow" },
  ] });
  writeFileSync(`${out}pinned-no-overlap.png`, await e.screenshot(file));
}

{
  const file = `${out}tmp-shapes.drawio`;
  const shapes = ["rect", "rounded", "ellipse", "rhombus", "text", "note", "cylinder", "actor", "cloud"] as const;
  await e.applyPatch({ file, ops: shapes.map((shape, k) => ({ op: "addNode" as const, id: shape, label: shape === "text" ? "Some text label" : shape, shape, geometry: { x: 20 + k * 170, y: 20 } })) });
  // addNode with explicit x,y but no w/h: sizes come from the shape defaults.
  writeFileSync(`${out}shapes-default-sizes.png`, await e.screenshot(file));
  console.log(JSON.stringify((await e.getSpec(file)).pages[0].nodes.map((n) => [n.id, n.geometry!.w, n.geometry!.h])));
}
await e.close();
