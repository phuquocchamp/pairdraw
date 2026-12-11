import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MeasuredScene } from "@diagent/spec";
import { lintScene } from "../src/index.ts";

const dir = fileURLToPath(new URL("../../../test/fixtures/lint-l1/", import.meta.url));
const load = (n: string) => MeasuredScene.parse(JSON.parse(readFileSync(dir + n + ".json", "utf8")));

const cases: [string, string, "error" | "warning", string[]][] = [
  ["overlap", "L1.overlap", "error", ["A", "B"]],
  ["edge-through-node", "L1.edge-through-node", "error", ["e1", "C"]],
  ["label-overflow", "L1.label-overflow", "warning", ["A"]],
  ["label-overlap", "L1.label-overlap", "warning", ["e1", "e2"]],
  ["edge-crossings", "L1.edge-crossings", "warning", ["h0", "h1", "h2", "v0", "v1"]],
  ["isolated-node", "L1.isolated-node", "warning", ["C"]],
  ["low-contrast", "L1.low-contrast", "warning", ["A"]],
  ["small-font", "L1.small-font", "warning", ["A"]],
];

describe("L1 fixtures", () => {
  it("every fixture file is covered and parses as MeasuredScene", () => {
    const files = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => f.replace(".json", "")).sort();
    expect(files).toEqual([...cases.map((c) => c[0]), "clean"].sort());
  });
  for (const [name, rule, severity, ids] of cases) {
    it(`${name} triggers exactly ${rule}`, () => {
      const scene = load(name);
      const issues = lintScene(scene);
      expect(issues.map((i) => i.rule)).toEqual([rule]);
      const [i] = issues;
      expect(i.severity).toBe(severity);
      expect(i.ids.slice().sort()).toEqual(ids.slice().sort());
      expect(i.page).toBe(scene.page);
      expect(i.message).toBeTruthy();
      expect(i.hint).toBeTruthy();
    });
  }
  it("clean realistic scene has no issues", () => expect(lintScene(load("clean"))).toEqual([]));
  it("crossingsWarnAt raises the threshold", () => {
    expect(lintScene(load("edge-crossings"), { crossingsWarnAt: 6 })).toEqual([]);
    expect(lintScene(load("edge-crossings"), { crossingsWarnAt: 5 })).toHaveLength(1);
  });
});

type Cells = MeasuredScene["cells"];
const scene = (cells: Cells): MeasuredScene => ({ page: "p", gridSize: 10, cells });
const v = (id: string, x: number, y: number, w: number, h: number, extra: object = {}): Cells[number] =>
  ({ kind: "vertex", id, parent: "1", container: false, shape: "rect", bounds: { x, y, w, h }, label: id, pinned: false, ...extra }) as Cells[number];
const e = (id: string, source: string | null, target: string | null, pts: number[][], extra: object = {}): Cells[number] =>
  ({ kind: "edge", id, parent: "1", source, target, points: pts.map(([x, y]) => ({ x, y })), label: "", ...extra }) as Cells[number];
const ruleList = (cells: Cells, o?: { crossingsWarnAt?: number }) => lintScene(scene(cells), o).map((i) => i.rule);

describe("L1 edge cases", () => {
  it("overlap: 1px sliver is tolerated, 2px is not", () => {
    expect(ruleList([v("A", 0, 0, 100, 50), v("B", 99, 0, 100, 50)])).toEqual([]);
    expect(ruleList([v("A", 0, 0, 100, 50), v("B", 98, 0, 100, 50)])).toEqual(["L1.overlap"]);
  });
  it("overlap: ancestor and descendant pairs are fine, siblings overlapping are not", () => {
    const box = { container: true };
    expect(ruleList([v("P", 0, 0, 300, 300, box), v("C", 10, 10, 50, 50, { parent: "P" }), v("G", 20, 20, 10, 10, { parent: "C", container: true })])).toEqual([]);
    expect(ruleList([v("P", 0, 0, 300, 300, box), v("C1", 10, 10, 50, 50, { parent: "P" }), v("C2", 30, 30, 50, 50, { parent: "P" })])).toEqual(["L1.overlap"]);
  });
  it("overlap: empty text shapes are ignored", () => {
    expect(ruleList([v("A", 0, 0, 100, 50), v("T", 10, 10, 50, 20, { shape: "text", label: "" })])).toEqual([]);
    expect(ruleList([v("A", 0, 0, 100, 50), v("T", 10, 10, 50, 20, { shape: "text", label: "hi" })])).toEqual(["L1.overlap"]);
  });
  it("edge-through-node: endpoints and their ancestors are exempt, border grazing is tolerated", () => {
    const cells = [v("A", 0, 0, 50, 50), v("B", 200, 0, 50, 50), v("M", 100, 0, 50, 50)];
    expect(ruleList([...cells, e("e", "A", "B", [[50, 25], [200, 25]])])).toContain("L1.edge-through-node");
    // runs along M's top border, within the 2px tolerance
    expect(ruleList([...cells, e("e", "A", "B", [[50, 1], [200, 1]])])).not.toContain("L1.edge-through-node");
    // a container that holds the target is not an obstacle
    const cont = [v("A", 0, 0, 50, 50), v("K", 100, -20, 200, 100, { container: true }), v("B", 200, 0, 50, 50, { parent: "K" })];
    expect(ruleList([...cont, e("e", "A", "B", [[50, 25], [200, 25]])])).toEqual([]);
  });
  it("label-overflow: within 2px is fine; text shapes and containers are skipped", () => {
    const lb = (x: number) => ({ labelBounds: { x, y: 10, w: 100, h: 16 } });
    expect(ruleList([v("A", 0, 0, 100, 40, lb(-2))])).toEqual([]);
    expect(ruleList([v("A", 0, 0, 100, 40, lb(-3))])).toEqual(["L1.label-overflow"]);
    expect(ruleList([v("A", 0, 0, 100, 40, { ...lb(-30), shape: "text" })])).toEqual([]);
    expect(ruleList([v("A", 0, 0, 100, 40, { ...lb(-30), container: true })])).toEqual([]);
  });
  it("label-overlap: label over a foreign vertex, but not over its own edge ends", () => {
    const cells = [v("A", 0, 0, 50, 50), v("B", 300, 0, 50, 50), v("X", 100, 100, 60, 40)];
    const el = (rect: object) => e("e", "A", "B", [[50, 25], [300, 25]], { label: "go", labelBounds: rect });
    expect(ruleList([...cells, el({ x: 120, y: 110, w: 30, h: 16 })]).filter((r) => r === "L1.label-overlap")).toEqual(["L1.label-overlap"]);
    expect(ruleList([...cells, el({ x: 40, y: 10, w: 30, h: 16 })]).filter((r) => r === "L1.label-overlap")).toEqual([]);
  });
  it("edge-crossings: counts pairs, ignores shared terminals, one issue with all edge ids", () => {
    const nodes = ["a", "b", "c", "d"].map((id, i) => v(id, i * 10, -100, 5, 5));
    // fan of 3 edges out of the same node never counts
    const fan = [e("f1", "a", "b", [[0, 0], [100, 100]]), e("f2", "a", "c", [[0, 0], [100, 0]]), e("f3", "a", "d", [[0, 0], [0, 100]])];
    expect(ruleList([...nodes, ...fan], { crossingsWarnAt: 0 })).toEqual([]);
    const cross = [e("x1", "a", "b", [[0, 0], [10, 10]]), e("x2", "c", "d", [[0, 10], [10, 0]])];
    expect(ruleList([...nodes, ...cross], { crossingsWarnAt: 1 })).toEqual([]);
    const out = lintScene(scene([...nodes, ...cross]), { crossingsWarnAt: 0 });
    expect(out).toHaveLength(1);
    expect(out[0].ids).toEqual(["x1", "x2"]);
  });
  it("isolated-node: needs at least one edge on the page; containers and text exempt", () => {
    expect(ruleList([v("A", 0, 0, 10, 10)])).toEqual([]);
    expect(ruleList([v("A", 0, 0, 10, 10), v("B", 50, 0, 10, 10), v("C", 100, 0, 10, 10, { container: true }), v("T", 150, 0, 10, 10, { shape: "text" }), e("e", "A", "B", [[10, 5], [50, 5]])])).toEqual([]);
  });
  it("low-contrast: defaults, threshold and short hex", () => {
    expect(ruleList([v("A", 0, 0, 10, 10)])).toEqual([]);
    expect(ruleList([v("A", 0, 0, 10, 10, { fontColor: "#ffffff" })])).toEqual(["L1.low-contrast"]);
    expect(ruleList([v("A", 0, 0, 10, 10, { fontColor: "#767676", fillColor: "#fff" })])).toEqual([]); // 4.54:1
    expect(ruleList([v("A", 0, 0, 10, 10, { fontColor: "#777", fillColor: "#fff" })])).toEqual(["L1.low-contrast"]); // 4.48:1
    expect(ruleList([v("A", 0, 0, 10, 10, { label: "", fontColor: "#ffffff" })])).toEqual([]); // no text to read
  });
  it("label-overflow: a label placed wholly outside the shape (actor style) is not an overflow", () => {
    expect(ruleList([v("A", 0, 0, 30, 60, { shape: "actor", labelBounds: { x: -6, y: 61, w: 42, h: 14 } })])).toEqual([]);
    expect(ruleList([v("A", 0, 0, 30, 60, { labelBounds: { x: -6, y: 50, w: 42, h: 14 } })])).toEqual(["L1.label-overflow"]);
  });
  it("small-font: 9 passes, 8.9 fails", () => {
    expect(ruleList([v("A", 0, 0, 10, 10, { fontSize: 9 })])).toEqual([]);
    expect(ruleList([v("A", 0, 0, 10, 10, { fontSize: 8.9 })])).toEqual(["L1.small-font"]);
  });
});

describe("L1 perf", () => {
  it("1000 vertices and 1500 edges lint in under 150 ms", () => {
    const cols = 40;
    const cells: Cells = [];
    for (let i = 0; i < 1000; i++) {
      const x = (i % cols) * 160;
      const y = Math.floor(i / cols) * 100;
      cells.push(v("n" + i, x, y, 100, 50, { labelBounds: { x: x + 8, y: y + 17, w: 84, h: 16 } }));
    }
    let k = 0;
    const link = (a: number, b: number, horizontal: boolean) => {
      const ax = (a % cols) * 160;
      const ay = Math.floor(a / cols) * 100;
      const pts = horizontal ? [[ax + 100, ay + 25], [ax + 160, ay + 25]] : [[ax + 50, ay + 50], [ax + 50, ay + 100]];
      cells.push(e("e" + k++, "n" + a, "n" + b, pts));
    };
    for (let i = 0; i < 1000 && k < 1500; i++) if (i % cols < cols - 1) link(i, i + 1, true);
    for (let i = 0; i < 960 && k < 1500; i++) link(i, i + cols, false);
    const s = scene(cells);
    expect(cells.filter((c) => c.kind === "edge")).toHaveLength(1500);
    const t0 = performance.now();
    const first = lintScene(s);
    const cold = performance.now() - t0;
    let best = Infinity;
    for (let r = 0; r < 5; r++) {
      const t = performance.now();
      lintScene(s);
      best = Math.min(best, performance.now() - t);
    }
    console.log(`L1 perf: cold ${cold.toFixed(1)} ms, best of 5 warm ${best.toFixed(1)} ms, issues ${first.length}`);
    expect(first).toEqual([]);
    expect(best).toBeLessThan(150);
    expect(cold).toBeLessThan(150);
  });
});

describe("L1 backdrops (hand drawn background rectangles)", () => {
  const inner = [v("A", 20, 20, 60, 40), v("B", 120, 20, 60, 40)];
  it("an unlabeled non-container vertex around other vertices gives no L1.overlap", () => {
    expect(ruleList([v("bg", 0, 0, 300, 200, { label: "" }), ...inner])).toEqual([]);
  });
  it("a filled vertex around other vertices gives no L1.overlap", () => {
    expect(ruleList([v("bg", 0, 0, 300, 200, { fillColor: "#dae8fc" }), ...inner])).toEqual([]);
  });
  it("a labeled, unfilled box around other vertices is still an error", () => {
    expect(ruleList([v("bg", 0, 0, 300, 200), ...inner])).toEqual(["L1.overlap", "L1.overlap"]);
  });
  it("a backdrop that only partly covers a vertex is still an error", () => {
    expect(ruleList([v("bg", 0, 0, 100, 200, { label: "" }), v("A", 60, 20, 80, 40)])).toEqual(["L1.overlap"]);
  });
  it("two ordinary overlapping vertices are still an error even when one is unlabeled", () => {
    expect(ruleList([v("A", 0, 0, 100, 50, { label: "" }), v("B", 50, 0, 100, 50)])).toEqual(["L1.overlap"]);
  });
  it("edges between vertices inside a backdrop do not pass through it; other crossings still do", () => {
    const bg = v("bg", 0, 0, 300, 200, { label: "" });
    expect(ruleList([bg, ...inner, e("e", "A", "B", [[80, 40], [120, 40]])])).not.toContain("L1.edge-through-node");
    const far = [v("X", 400, 0, 50, 50), v("Y", 600, 0, 50, 50)];
    // X and Y are outside the backdrop: an edge through it is a real finding
    expect(ruleList([v("bg2", 440, 100, 100, 100, { label: "" }), ...far, e("e2", "X", "Y", [[450, 150], [600, 150]])])).toContain("L1.edge-through-node");
  });
  it("labels of vertices inside a backdrop are not reported against it", () => {
    const lb = (x: number, y: number) => ({ labelBounds: { x, y, w: 40, h: 14 } });
    expect(ruleList([v("bg", 0, 0, 300, 200, { label: "" }), v("A", 20, 20, 60, 40, lb(30, 30))])).toEqual([]);
  });
});
