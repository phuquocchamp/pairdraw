import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LayoutAlgorithm } from "@pairdraw/spec";
import { Engine } from "../../../apps/daemon/src/engine.ts";

let engine: Engine;
let n = 0;
const dir = mkdtempSync(join(tmpdir(), "pairdraw-bridge-"));
const newFile = () => join(dir, `d${n++}.drawio`);
const nodes = async (f: string) => (await engine.getSpec(f)).pages[0].nodes;
const depth = (f: string) => engine.evaluate<number>(f, "pairdraw.undoDepth()");

beforeAll(async () => {
  engine = new Engine({ port: 0 });
  await engine.start();
}, 60000);
afterAll(async () => { await engine.close(); });

describe("bridge in real drawio", () => {
  it("creates a diagram from empty with ids kept verbatim", async () => {
    const file = newFile();
    const r = await engine.applyPatch({ file, ops: [
      { op: "addNode", id: "web", label: "Web", shape: "rounded" },
      { op: "addNode", id: "db", label: "DB", shape: "cylinder" },
      { op: "addEdge", id: "e1", source: "web", target: "db", label: "reads" },
    ] });
    expect(r).toMatchObject({ ok: true, applied: 3 });
    const spec = await engine.getSpec(file);
    expect(spec.pages[0].nodes.map((x) => [x.id, x.label, x.shape])).toEqual([["web", "Web", "rounded"], ["db", "DB", "cylinder"]]);
    expect(spec.pages[0].edges).toEqual([{ id: "e1", source: "web", target: "db", label: "reads" }]);
  });

  it("update, remove (with connected edges) and edge ops", async () => {
    const file = newFile();
    await engine.applyPatch({ file, ops: [
      { op: "addNode", id: "a", label: "A", geometry: { x: 0, y: 0 } },
      { op: "addNode", id: "b", label: "B", geometry: { x: 200, y: 0 } },
      { op: "addEdge", id: "e", source: "a", target: "b" },
    ] });
    await engine.applyPatch({ file, ops: [
      { op: "update", id: "a", label: "A <&> 2", geometry: { x: 10, w: 150 }, style: { fillColor: "#ff0000" } },
    ] });
    const a = (await nodes(file)).find((x) => x.id === "a")!;
    expect(a.label).toBe("A <&> 2");
    expect(a.geometry).toMatchObject({ x: 10, y: 0, w: 150 });
    await engine.applyPatch({ file, ops: [{ op: "remove", id: "a" }] });
    const spec = await engine.getSpec(file);
    expect(spec.pages[0].nodes.map((x) => x.id)).toEqual(["b"]);
    expect(spec.pages[0].edges).toEqual([]);
  });

  it("a whole patch is one undo step", async () => {
    const file = newFile();
    await engine.open(file);
    const before = await depth(file);
    await engine.applyPatch({ file, ops: [
      { op: "addNode", id: "a", label: "A" }, { op: "addNode", id: "b", label: "B" },
      { op: "addEdge", id: "e", source: "a", target: "b" }, { op: "layout", algorithm: "verticalflow" },
    ] });
    expect(await depth(file)).toBe(before + 1);
    await engine.evaluate(file, "pairdraw.undo()");
    expect((await nodes(file)).length).toBe(0);
  });

  it("layout keeps pinned node coordinates unchanged", async () => {
    const file = newFile();
    await engine.applyPatch({ file, ops: [
      { op: "addNode", id: "root", label: "Root", geometry: { x: 500, y: 300 } },
      ...["a", "b", "c"].map((id) => ({ op: "addNode" as const, id, label: id })),
      ...["a", "b", "c"].map((id) => ({ op: "addEdge" as const, id: `e${id}`, source: "root", target: id })),
      { op: "pin", id: "root", pinned: true },
      { op: "pin", id: "b", pinned: true },
    ] });
    const before = await nodes(file);
    const r = await engine.applyPatch({ file, ops: [{ op: "layout", algorithm: "verticalflow" }] });
    expect(r.ok).toBe(true);
    const after = await nodes(file);
    for (const id of ["root", "b"]) {
      expect(after.find((x) => x.id === id)!.geometry).toEqual(before.find((x) => x.id === id)!.geometry);
      expect(after.find((x) => x.id === id)!.pinned).toBe(true);
    }
    expect(after.find((x) => x.id === "a")!.geometry).not.toEqual(before.find((x) => x.id === "a")!.geometry);
  });

  it("every spec layout preset runs and moves nodes (catches renamed presets after a drawio upgrade)", async () => {
    for (const algorithm of LayoutAlgorithm.options) {
      const file = newFile();
      await engine.applyPatch({ file, ops: [
        ...["r", "x", "y", "z"].map((id) => ({ op: "addNode" as const, id, label: id, geometry: { x: 0, y: 0 } })),
        ...["x", "y", "z"].map((id) => ({ op: "addEdge" as const, id: `e${id}`, source: "r", target: id })),
      ] });
      const r = await engine.applyPatch({ file, ops: [{ op: "layout", algorithm }] });
      expect(r, algorithm).toMatchObject({ ok: true });
      const pos = new Set((await nodes(file)).map((x) => `${x.geometry!.x},${x.geometry!.y}`));
      expect(pos.size, algorithm).toBeGreaterThan(1);
    }
  });

  it("old layout names are rejected", async () => {
    const r = await engine.applyPatch({ file: newFile(), ops: [{ op: "layout", algorithm: "hierarchical" } as never] });
    expect(r.ok).toBe(false);
  });

  it("layout with scope moves only those cells", async () => {
    const file = newFile();
    await engine.applyPatch({ file, ops: [
      ...["a", "b", "c", "d", "e"].map((id) => ({ op: "addNode" as const, id, label: id, geometry: { x: 7, y: 11 } })),
      { op: "addEdge", id: "e1", source: "a", target: "b" }, { op: "addEdge", id: "e2", source: "a", target: "c" },
      { op: "addEdge", id: "e3", source: "d", target: "e" },
    ] });
    const before = await nodes(file);
    const r = await engine.applyPatch({ file, ops: [{ op: "layout", algorithm: "horizontalflow", scope: ["a", "b", "c"] }] });
    expect(r.ok).toBe(true);
    const after = await nodes(file);
    for (const id of ["d", "e"]) expect(after.find((x) => x.id === id)!.geometry).toEqual(before.find((x) => x.id === id)!.geometry);
    const moved = ["a", "b", "c"].map((id) => JSON.stringify(after.find((x) => x.id === id)!.geometry));
    expect(new Set(moved).size).toBe(3);
  });

  it("circle layout runs, also with a scope", async () => {
    const file = newFile();
    await engine.applyPatch({ file, ops: [
      ...["a", "b", "c", "d"].map((id) => ({ op: "addNode" as const, id, label: id, geometry: { x: 0, y: 0 } })),
    ] });
    expect((await engine.applyPatch({ file, ops: [{ op: "layout", algorithm: "circle" }] })).ok).toBe(true);
    expect(new Set((await nodes(file)).map((x) => `${x.geometry!.x},${x.geometry!.y}`)).size).toBe(4);
    const f2 = newFile();
    await engine.applyPatch({ file: f2, ops: ["a", "b", "c"].map((id) => ({ op: "addNode" as const, id, label: id, geometry: { x: 1, y: 2 } })) });
    expect((await engine.applyPatch({ file: f2, ops: [{ op: "layout", algorithm: "circle", scope: ["a", "b"] }] })).ok).toBe(true);
    const ns = await nodes(f2);
    expect(ns.find((x) => x.id === "c")!.geometry).toMatchObject({ x: 1, y: 2 });
    expect(ns.find((x) => x.id === "a")!.geometry).not.toEqual(ns.find((x) => x.id === "b")!.geometry);
  });

  it("no unpinned vertex overlaps a pinned one after layout", async () => {
    for (const algorithm of ["verticalflow", "horizontaltree", "organic", "circle"] as const) {
      const file = newFile();
      // Pinned nodes sit where a layout would put the others (around the top left origin).
      await engine.applyPatch({ file, ops: [
        { op: "addNode", id: "p1", label: "P1", geometry: { x: 0, y: 0 } },
        { op: "addNode", id: "p2", label: "P2", geometry: { x: 150, y: 80 } },
        ...["a", "b", "c", "d", "e"].map((id) => ({ op: "addNode" as const, id, label: id })),
        ...["a", "b", "c", "d", "e"].map((id) => ({ op: "addEdge" as const, id: `e${id}`, source: "p1", target: id })),
        { op: "addEdge", id: "ep", source: "p1", target: "p2" },
        { op: "pin", id: "p1", pinned: true }, { op: "pin", id: "p2", pinned: true },
      ] });
      const before = await nodes(file);
      await engine.applyPatch({ file, ops: [{ op: "layout", algorithm }] });
      const after = await nodes(file);
      for (const id of ["p1", "p2"]) expect(after.find((x) => x.id === id)!.geometry, algorithm).toEqual(before.find((x) => x.id === id)!.geometry);
      for (const u of after.filter((x) => !x.pinned)) for (const p of after.filter((x) => x.pinned)) {
        const a = u.geometry!, b = p.geometry!;
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlap, `${algorithm}: ${u.id} vs ${p.id}`).toBe(false);
      }
    }
  });

  it("addNode default sizes depend on the shape; explicit w/h wins", async () => {
    const file = newFile();
    const shapes = ["rect", "rounded", "ellipse", "rhombus", "note", "cylinder", "actor", "cloud"] as const;
    await engine.applyPatch({ file, ops: [
      ...shapes.map((shape) => ({ op: "addNode" as const, id: shape, label: shape, shape })),
      { op: "addNode", id: "t", label: "A fairly long text label for sizing", shape: "text" },
      { op: "addNode", id: "t2", label: "x", shape: "text" },
      { op: "addNode", id: "half", label: "h", shape: "actor", geometry: { w: 50 } },
    ] });
    const g = (id: string) => (async () => (await nodes(file)).find((x) => x.id === id)!.geometry!)();
    expect(await g("actor")).toMatchObject({ w: 30, h: 60 });
    expect(await g("cylinder")).toMatchObject({ w: 60, h: 80 });
    expect(await g("rhombus")).toMatchObject({ w: 80, h: 80 });
    expect(await g("rect")).toMatchObject({ w: 120, h: 60 });
    expect(await g("half")).toMatchObject({ w: 50, h: 60 });
    const long = await g("t"), short = await g("t2");
    expect(long.w).toBeGreaterThan(short.w);
    expect(short.w).toBeGreaterThanOrEqual(40);
  });

  it("edge points: set on addEdge, replaced and cleared by update, rejected on a vertex", async () => {
    const file = newFile();
    const pts = (id: string) => engine.evaluate<{ x: number; y: number }[]>(file, `(__pairdrawUi.editor.graph.model.getCell(${JSON.stringify(id)}).geometry.points || []).map((p) => ({ x: p.x, y: p.y }))`);
    const r = await engine.applyPatch({ file, ops: [
      { op: "addNode", id: "a", label: "A", geometry: { x: 0, y: 0, w: 60, h: 40 } },
      { op: "addNode", id: "b", label: "B", geometry: { x: 300, y: 200, w: 60, h: 40 } },
      { op: "addEdge", id: "e", source: "a", target: "b", points: [{ x: 150, y: 20 }, { x: 150, y: 220 }] },
    ] });
    expect(r.ok).toBe(true);
    expect(await pts("e")).toEqual([{ x: 150, y: 20 }, { x: 150, y: 220 }]);
    expect((await engine.applyPatch({ file, ops: [{ op: "update", id: "e", points: [{ x: 200, y: 20 }] }] })).ok).toBe(true);
    expect(await pts("e")).toEqual([{ x: 200, y: 20 }]);
    expect((await engine.applyPatch({ file, ops: [{ op: "update", id: "e", points: null }] })).ok).toBe(true);
    expect(await pts("e")).toEqual([]);
    const bad = await engine.applyPatch({ file, ops: [{ op: "update", id: "a", points: [{ x: 1, y: 1 }] }] });
    expect(bad.ok).toBe(false);
    expect(bad.error).toMatch(/points only apply to edges/);
  });

  it("edge points are page coordinates, also for an edge between cells inside a container", async () => {
    const file = newFile();
    const r = await engine.applyPatch({ file, ops: [
      { op: "addNode", id: "box", label: "Box", geometry: { x: 200, y: 100, w: 400, h: 300 }, style: { container: "1" } },
      { op: "addNode", id: "a", label: "A", parent: "box", geometry: { x: 20, y: 40, w: 60, h: 40 } },
      { op: "addNode", id: "b", label: "B", parent: "box", geometry: { x: 300, y: 200, w: 60, h: 40 } },
      { op: "addEdge", id: "e", source: "a", target: "b", style: { edgeStyle: "none" }, points: [{ x: 350, y: 160 }] }, // straight: the polyline is exactly the waypoints
    ] });
    expect(r.ok).toBe(true);
    const abs = () => engine.evaluate<{ parent: string; pts: { x: number; y: number }[] }>(file, `(() => {
      const g = __pairdrawUi.editor.graph, e = g.model.getCell("e"), v = g.view, s = v.getState(e);
      return { parent: e.parent.id, pts: s.absolutePoints.slice(1, -1).map((p) => ({ x: Math.round(p.x / v.scale - v.translate.x), y: Math.round(p.y / v.scale - v.translate.y) })) };
    })()`);
    expect(await abs()).toEqual({ parent: "box", pts: [{ x: 350, y: 160 }] });
    expect((await engine.applyPatch({ file, ops: [{ op: "update", id: "e", points: [{ x: 420, y: 180 }] }] })).ok).toBe(true);
    expect((await abs()).pts).toEqual([{ x: 420, y: 180 }]);
  });

  it("update does not move a pinned cell and reports a warning", async () => {
    const file = newFile();
    await engine.applyPatch({ file, ops: [{ op: "addNode", id: "p", label: "P", geometry: { x: 5, y: 6 } }, { op: "pin", id: "p", pinned: true }] });
    const r = await engine.applyPatch({ file, ops: [{ op: "update", id: "p", geometry: { x: 99 } }] });
    expect(r.ok).toBe(true);
    expect(r.issues.find((i) => i.rule === "patch.pinned-not-moved")).toMatchObject({ severity: "warning", ids: ["p"] });
    expect((await nodes(file))[0].geometry).toMatchObject({ x: 5, y: 6 });
  });

  it("group nests children and keeps their absolute position", async () => {
    const file = newFile();
    await engine.applyPatch({ file, ops: [
      { op: "addNode", id: "a", label: "A", geometry: { x: 100, y: 100 } },
      { op: "addNode", id: "b", label: "B", geometry: { x: 300, y: 100 } },
      { op: "group", id: "g", children: ["a", "b"], label: "Group" },
    ] });
    const ns = await nodes(file);
    expect(ns.find((x) => x.id === "a")!.parent).toBe("g");
    expect(ns.find((x) => x.id === "g")!.shape).toBe("group");
  });

  it("failed patch is atomic: duplicate id and unknown id leave nothing behind", async () => {
    const file = newFile();
    await engine.applyPatch({ file, ops: [{ op: "addNode", id: "a", label: "A" }] });
    const before = await depth(file);
    const r1 = await engine.applyPatch({ file, ops: [{ op: "addNode", id: "z", label: "Z" }, { op: "addNode", id: "a", label: "dup" }] });
    expect(r1.ok).toBe(false);
    expect(r1.error).toMatch(/duplicate id: a/);
    const r2 = await engine.applyPatch({ file, ops: [{ op: "addEdge", id: "e", source: "a", target: "nope" }] });
    expect(r2.ok).toBe(false);
    expect((await nodes(file)).map((x) => x.id)).toEqual(["a"]);
    expect(await depth(file)).toBe(before);
  });
});

// Page ops (edit_pages): add, rename, remove, duplicate, move.
const load = (f: string, xml: string) => engine.evaluate(f, `pairdraw.loadXml(${JSON.stringify(xml)})`);
const pageXml = (id: string, cells: string) =>
  `<diagram id="${id}" name="${id.toUpperCase()}"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel></diagram>`;
const cellXml = (id: string) => `<mxCell id="${id}" value="${id}" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>`;
const two = () => `<mxfile>${pageXml("p1", cellXml("a"))}${pageXml("p2", cellXml("b"))}</mxfile>`;
const pages = async (f: string) => (await engine.getSpec(f)).pages.map((p) => [p.id, p.name]);
const current = (f: string) => engine.evaluate<string>(f, "__pairdrawUi.currentPage.getId()");

async function fresh() {
  const file = newFile();
  await engine.open(file);
  await load(file, two());
  return file;
}

describe("page ops", () => {
  it("addPage puts a blank page last, or after a page; patch_diagram can draw on it", async () => {
    const file = await fresh();
    const r = await engine.applyPageOps({ file, ops: [{ op: "addPage", id: "p3", name: "Login" }, { op: "addPage", id: "p0", name: "Intro", after: "P1" }] });
    expect(r).toMatchObject({ ok: true, applied: 2 });
    expect(r.pages).toEqual([{ id: "p1", name: "P1" }, { id: "p0", name: "Intro" }, { id: "p2", name: "P2" }, { id: "p3", name: "Login" }]);
    expect(await pages(file)).toEqual([["p1", "P1"], ["p0", "Intro"], ["p2", "P2"], ["p3", "Login"]]);
    expect(await current(file)).toBe("p1");
    expect((await engine.applyPatch({ file, page: "Login", ops: [{ op: "addNode", id: "x", label: "x" }] })).ok).toBe(true);
    const spec = await engine.getSpec(file);
    expect(spec.pages[3].nodes.map((x) => x.id)).toEqual(["x"]);
    expect(spec.pages[1].nodes).toEqual([]);
  });

  it("addPage without id gets a fresh id", async () => {
    const file = await fresh();
    const r = await engine.applyPageOps({ file, ops: [{ op: "addPage", name: "New" }] });
    expect(r.ok).toBe(true);
    const added = r.pages[2];
    expect(added.name).toBe("New");
    expect(["p1", "p2"]).not.toContain(added.id);
  });

  it("renamePage, movePage and removePage by id or name", async () => {
    const file = await fresh();
    let r = await engine.applyPageOps({ file, ops: [{ op: "renamePage", page: "p2", name: "Second" }, { op: "movePage", page: "Second", index: 0 }] });
    expect(r.ok).toBe(true);
    expect(await pages(file)).toEqual([["p2", "Second"], ["p1", "P1"]]);
    r = await engine.applyPageOps({ file, ops: [{ op: "removePage", page: "P1" }] });
    expect(r.ok).toBe(true);
    expect(await pages(file)).toEqual([["p2", "Second"]]);
    expect(await current(file)).toBe("p2"); // the engine showed p1, the page that went
  });

  it("duplicatePage copies the cells under new ids, after the source", async () => {
    const file = await fresh();
    const r = await engine.applyPageOps({ file, ops: [{ op: "duplicatePage", page: "p2", id: "p2b", name: "P2 copy" }] });
    expect(r.ok).toBe(true);
    const spec = await engine.getSpec(file);
    expect(spec.pages.map((p) => p.id)).toEqual(["p1", "p2", "p2b"]);
    expect(spec.pages[2].nodes.map((x) => x.label)).toEqual(["b"]);
    expect(spec.pages[2].nodes[0].id).not.toBe("b");
    expect(spec.pages[1].nodes.map((x) => x.id)).toEqual(["b"]);
    expect(await current(file)).toBe("p1");
  });

  it("a bad op changes nothing", async () => {
    const file = await fresh();
    for (const ops of [
      [{ op: "addPage", id: "ok", name: "ok" }, { op: "renamePage", page: "nope", name: "x" }],
      [{ op: "addPage", id: "p2", name: "dup id" }],
      [{ op: "removePage", page: "p1" }, { op: "removePage", page: "p2" }],
      [{ op: "movePage", page: "p1", index: 5 }],
    ]) {
      const r = await engine.applyPageOps({ file, ops: ops as never });
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/^op \d/);
      expect(await pages(file)).toEqual([["p1", "P1"], ["p2", "P2"]]);
    }
  });

  it("a name shared by two pages must be given as an id", async () => {
    const file = await fresh();
    await engine.applyPageOps({ file, ops: [{ op: "renamePage", page: "p2", name: "P1" }] });
    const r = await engine.applyPageOps({ file, ops: [{ op: "removePage", page: "P1" }] });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/not unique/);
    expect((await engine.applyPatch({ file, page: "P1", ops: [{ op: "addNode", id: "z", label: "z" }] })).error).toMatch(/not unique/);
  });

  it("all ops of one call are one undo step", async () => {
    const file = await fresh();
    const depth = await engine.evaluate<number>(file, "pairdraw.undoDepth()");
    await engine.applyPageOps({ file, ops: [{ op: "addPage", id: "p3", name: "C" }, { op: "renamePage", page: "p1", name: "A" }, { op: "movePage", page: "p3", index: 0 }] });
    expect(await engine.evaluate<number>(file, "pairdraw.undoDepth()")).toBe(depth + 1);
    await engine.evaluate(file, "pairdraw.undo()");
    expect(await pages(file)).toEqual([["p1", "P1"], ["p2", "P2"]]);
  });

  it("is saved to the file", async () => {
    const file = await fresh();
    await engine.applyPageOps({ file, ops: [{ op: "addPage", id: "p3", name: "Saved" }] });
    await engine.save(file);
    expect(readFileSync(file, "utf8")).toMatch(/<diagram[^>]*name="Saved"/);
  });
});
