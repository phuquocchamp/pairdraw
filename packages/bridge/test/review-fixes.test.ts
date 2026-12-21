// Regression tests for the G1 code review findings. Same harness as bridge.test.ts, own engine and port.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Engine } from "../../../apps/daemon/src/engine.ts";

let engine: Engine;
let n = 0;
const dir = mkdtempSync(join(tmpdir(), "pairdraw-bridge-fix-"));
const newFile = () => join(dir, `f${n++}.drawio`);
const nodes = async (f: string) => (await engine.getSpec(f)).pages[0].nodes;
const ids = async (f: string) => (await nodes(f)).map((x) => x.id);
const load = (f: string, xml: string) => engine.evaluate(f, `pairdraw.loadXml(${JSON.stringify(xml)})`);

const cell = (id: string, extra: string, geo: string) => `<mxCell id="${id}" ${extra}>${geo}</mxCell>`;
const vgeo = (x: number, y: number, w = 80, h = 40) => `<mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry"/>`;
const page = (id: string, cells: string) =>
  `<diagram id="${id}" name="${id}"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel></diagram>`;

beforeAll(async () => {
  engine = new Engine({ port: 4841 });
  await engine.start();
}, 60000);
afterAll(async () => { await engine.close(); });

describe("review fixes: atomicity", () => {
  it("a failed patch is rolled back even after more than 100 successful patches (undo history is capped)", async () => {
    const file = newFile();
    await engine.open(file);
    const done = await engine.evaluate<number>(file, `(() => { let ok = 0;
      for (let i = 0; i < 105; i++) if (pairdraw.applyOps([{ op: 'addNode', id: 'n' + i, label: 'n' }]).ok) ok++;
      return ok; })()`);
    expect(done).toBe(105);
    const before = (await ids(file)).length;
    const r = await engine.applyPatch({ file, ops: [{ op: "addNode", id: "late1", label: "x" }, { op: "addNode", id: "n3", label: "dup" }] });
    expect(r.ok).toBe(false);
    expect(await ids(file)).not.toContain("late1");
    expect((await ids(file)).length).toBe(before);
    // the next good patch still works and is saved without late1
    expect((await engine.applyPatch({ file, ops: [{ op: "addNode", id: "late2", label: "y" }] })).ok).toBe(true);
    expect(await ids(file)).not.toContain("late1");
  }, 120000);

  it("success is still one undo step after the history is full", async () => {
    const file = newFile();
    await engine.open(file);
    await engine.evaluate(file, `(() => { for (let i = 0; i < 102; i++) pairdraw.applyOps([{ op: 'addNode', id: 'n' + i, label: 'n' }]); })()`);
    await engine.applyPatch({ file, ops: [{ op: "addNode", id: "a", label: "A" }, { op: "addNode", id: "b", label: "B" }] });
    await engine.evaluate(file, "pairdraw.undo()");
    const now = await ids(file);
    expect(now).not.toContain("a");
    expect(now).not.toContain("b");
    expect(now).toContain("n101");
  }, 120000);
});

describe("review fixes: root and layer cells", () => {
  it.each([
    [{ op: "remove", id: "0" }],
    [{ op: "remove", id: "1" }],
    [{ op: "update", id: "1", label: "x" }],
    [{ op: "update", id: "0", style: { fillColor: "#fff" } }],
    [{ op: "group", id: "g", children: ["1"] }],
    [{ op: "pin", id: "1", pinned: true }],
    [{ op: "pin", id: "L2", pinned: true }],
    [{ op: "remove", id: "L2" }],
    [{ op: "addNode", id: "x", label: "x", parent: "0" }],
    [{ op: "addEdge", id: "e", source: "a", target: "1" }],
  ])("rejects %j and rolls back", async (op) => {
    const file = newFile();
    await engine.open(file);
    await load(file, `<mxfile>${page("p", `<mxCell id="L2" parent="0"/>` + cell("a", `vertex="1" parent="1"`, vgeo(0, 0)))}</mxfile>`);
    const r = await engine.applyPatch({ file, ops: [{ op: "addNode", id: "ok", label: "ok" }, op as never] });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/root or layer|root cell/);
    expect(await ids(file)).toEqual(["a"]);
    const xml = await engine.evaluate<string>(file, "pairdraw.exportXml()");
    expect(xml).toContain('id="1"');
  });
});

describe("review fixes: untrusted labels", () => {
  it("an onerror payload in a label does not run in the engine page", async () => {
    const file = newFile();
    await engine.open(file);
    const evil = `&lt;img src=&quot;x&quot; onerror=&quot;window.__pwned=1&quot;&gt;Hi&lt;b&gt;there&lt;/b&gt;`;
    await load(file, `<mxfile>${page("p", cell("a", `value="${evil}" style="html=1;" vertex="1" parent="1"`, vgeo(0, 0)))}</mxfile>`);
    const spec = await engine.getSpec(file);
    await engine.screenshot(file); // renders the label in the render page too
    await new Promise((r) => setTimeout(r, 500)); // an image error event is async
    expect(await engine.evaluate(file, "window.__pwned")).toBeUndefined();
    expect(spec.pages[0].nodes[0].label).toBe("Hithere");
  });
});

describe("review fixes: pages", () => {
  const two = () => `<mxfile>${page("p1", cell("a", `value="A" vertex="1" parent="1"`, vgeo(0, 0)))}${page("p2", cell("b", `value="B" vertex="1" parent="1"`, vgeo(0, 0)))}</mxfile>`;
  const current = (f: string) => engine.evaluate<string>(f, "__pairdrawUi.currentPage.getId()");

  it("a patch without page targets the first page, even after an earlier patch on another page", async () => {
    const file = newFile();
    await engine.open(file);
    await load(file, two());
    expect((await engine.applyPatch({ file, page: "p2", ops: [{ op: "addNode", id: "b2", label: "x" }] })).ok).toBe(true);
    expect((await engine.applyPatch({ file, ops: [{ op: "addNode", id: "a2", label: "x" }] })).ok).toBe(true);
    const spec = await engine.getSpec(file);
    expect(spec.pages.map((p) => [p.id, p.nodes.map((x) => x.id).sort()])).toEqual([["p1", ["a", "a2"]], ["p2", ["b", "b2"]]]);
  });

  it("the tab selection is restored after a patch on another page; one undo entry is added", async () => {
    const file = newFile();
    await engine.open(file);
    await load(file, two());
    expect(await current(file)).toBe("p1");
    const depth = await engine.evaluate<number>(file, "pairdraw.undoDepth()");
    await engine.applyPatch({ file, page: "p2", ops: [{ op: "addNode", id: "b2", label: "x" }] });
    expect(await current(file)).toBe("p1");
    expect(await engine.evaluate<number>(file, "pairdraw.undoDepth()")).toBe(depth + 1);
  });

  it("a failed patch on another page is rolled back and the selection restored", async () => {
    const file = newFile();
    await engine.open(file);
    await load(file, two());
    const r = await engine.applyPatch({ file, page: "p2", ops: [{ op: "addNode", id: "z", label: "z" }, { op: "addNode", id: "b", label: "dup" }] });
    expect(r.ok).toBe(false);
    expect(await current(file)).toBe("p1");
    expect((await engine.getSpec(file)).pages[1].nodes.map((x) => x.id)).toEqual(["b"]);
  });

  it("unknown page fails cleanly", async () => {
    const file = newFile();
    await engine.open(file);
    const r = await engine.applyPatch({ file, page: "nope", ops: [{ op: "addNode", id: "z", label: "z" }] });
    expect(r).toMatchObject({ ok: false });
    expect(r.error).toMatch(/unknown page/);
  });
});

describe("review fixes: pinned and style guarantees", () => {
  it("update with style keeps pairdrawPinned; setting or clearing it through style is rejected", async () => {
    const file = newFile();
    await engine.applyPatch({ file, ops: [{ op: "addNode", id: "p", label: "P", geometry: { x: 1, y: 2 } }, { op: "pin", id: "p", pinned: true }] });
    expect((await engine.applyPatch({ file, ops: [{ op: "update", id: "p", style: { fillColor: "#ff0000" } }] })).ok).toBe(true);
    expect((await nodes(file))[0].pinned).toBe(true);
    const r = await engine.applyPatch({ file, ops: [{ op: "update", id: "p", style: { pairdrawPinned: null } }] });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/pin op/);
    expect((await nodes(file))[0].pinned).toBe(true);
    expect((await engine.applyPatch({ file, ops: [{ op: "addNode", id: "q", label: "q", style: { pairdrawPinned: "1" } }] })).ok).toBe(false);
  });

  it("removing a pinned cell (or a group holding one) works with a patch.removed-pinned warning", async () => {
    const file = newFile();
    await engine.applyPatch({ file, ops: [
      { op: "addNode", id: "p", label: "P", geometry: { x: 1, y: 2 } }, { op: "pin", id: "p", pinned: true },
      { op: "addNode", id: "q", label: "Q", geometry: { x: 300, y: 2 } }, { op: "pin", id: "q", pinned: true },
      { op: "group", id: "g", children: ["q"] },
    ] });
    const r1 = await engine.applyPatch({ file, ops: [{ op: "remove", id: "p" }] });
    expect(r1.ok).toBe(true);
    expect(r1.issues.find((i) => i.rule === "patch.removed-pinned")).toMatchObject({ severity: "warning", ids: ["p"] });
    const r2 = await engine.applyPatch({ file, ops: [{ op: "remove", id: "g" }] });
    expect(r2.issues.find((i) => i.rule === "patch.removed-pinned")).toMatchObject({ ids: ["q"] });
    expect(await ids(file)).toEqual([]);
    const r3 = await engine.applyPatch({ file, ops: [{ op: "addNode", id: "u", label: "u" }, { op: "remove", id: "u" }] });
    expect(r3.issues.some((i) => i.rule === "patch.removed-pinned")).toBe(false);
  });

  it.each([
    [{ "fillColor=red;strokeColor": "#000" }],
    [{ "a;b": "1" }],
    [{ fillColor: "red;strokeColor=blue" }],
    [{ "": "1" }],
  ])("style %j cannot smuggle extra keys (spec and bridge both reject)", async (style) => {
    const file = newFile();
    await engine.applyPatch({ file, ops: [{ op: "addNode", id: "a", label: "A" }] });
    const r = await engine.applyPatch({ file, ops: [{ op: "update", id: "a", style }] });
    expect(r.ok).toBe(false);
    // straight to the bridge, without the schema in front
    const direct = await engine.evaluate<{ ok: boolean; error: string }>(file, `pairdraw.applyOps([{ op: 'update', id: 'a', style: ${JSON.stringify(style)} }])`);
    expect(direct.ok).toBe(false);
    expect(direct.error).toMatch(/style/);
    const xml = await engine.evaluate<string>(file, "pairdraw.exportXml()");
    expect(xml).not.toContain("strokeColor=blue");
    expect(xml).not.toContain("fillColor=red");
  });

  it("a pinned cell inside a group keeps its absolute position when layout moves the group", async () => {
    const file = newFile();
    await engine.open(file);
    await load(file, `<mxfile>${page("p", [
      cell("g", `value="G" style="swimlane;whiteSpace=wrap;html=1;container=1;startSize=24;" vertex="1" parent="1"`, vgeo(400, 300, 200, 150)),
      cell("pc", `value="P" style="html=1;pairdrawPinned=1;" vertex="1" parent="g"`, vgeo(30, 50, 60, 30)),
      cell("oc", `value="O" style="html=1;" vertex="1" parent="g"`, vgeo(110, 50, 60, 30)),
      cell("a", `value="A" style="html=1;" vertex="1" parent="1"`, vgeo(0, 0)),
      cell("b", `value="B" style="html=1;" vertex="1" parent="1"`, vgeo(0, 0)),
      cell("e1", `edge="1" source="a" target="g" parent="1"`, `<mxGeometry relative="1" as="geometry"/>`),
      cell("e2", `edge="1" source="g" target="b" parent="1"`, `<mxGeometry relative="1" as="geometry"/>`),
    ].join(""))}</mxfile>`);
    // Absolute model coordinates from the rendered view state of the first page.
    const abs = () => engine.evaluate<{ g: { x: number; y: number }; pc: { x: number; y: number } }>(file, `(() => {
      const g = __pairdrawUi.editor.graph, v = g.view;
      const at = (id) => { const s = v.getState(g.model.getCell(id)); return { x: Math.round(s.x / v.scale - v.translate.x), y: Math.round(s.y / v.scale - v.translate.y) }; };
      return { g: at("g"), pc: at("pc") };
    })()`);
    const before = await abs();
    const r = await engine.applyPatch({ file, ops: [{ op: "layout", algorithm: "verticalflow" }] });
    expect(r.ok).toBe(true);
    const after = await abs();
    expect(after.g).not.toEqual(before.g); // the group really moved
    expect(after.pc).toEqual(before.pc);
  });
});

describe("review fixes: scoped layout", () => {
  it("does not crash on an edge with a null terminal and bend points", async () => {
    const file = newFile();
    await engine.open(file);
    await load(file, `<mxfile>${page("p", [
      cell("p1", `value="P" style="html=1;pairdrawPinned=1;" vertex="1" parent="1"`, vgeo(500, 400)),
      cell("a", `value="A" style="html=1;" vertex="1" parent="1"`, vgeo(0, 0)),
      cell("b", `value="B" style="html=1;" vertex="1" parent="1"`, vgeo(0, 0)),
      cell("e1", `edge="1" source="p1" target="a" parent="1"`, `<mxGeometry relative="1" as="geometry"/>`),
      cell("e2", `edge="1" source="a" target="b" parent="1"`, `<mxGeometry relative="1" as="geometry"/>`),
      cell("dangling", `edge="1" target="b" parent="1"`, `<mxGeometry relative="1" as="geometry"><mxPoint x="5" y="5" as="sourcePoint"/><Array as="points"><mxPoint x="50" y="50"/><mxPoint x="90" y="50"/></Array></mxGeometry>`),
    ].join(""))}</mxfile>`);
    const r = await engine.applyPatch({ file, ops: [{ op: "layout", algorithm: "verticalflow", scope: ["p1", "a", "b"] }] });
    expect(r.error).toBeUndefined();
    expect(r.ok).toBe(true);
  });
});
