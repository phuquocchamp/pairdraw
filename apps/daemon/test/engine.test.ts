import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Engine, hasLintScene } from "../src/engine.ts";

let engine: Engine;
const dir = mkdtempSync(join(tmpdir(), "diagent-engine-"));

beforeAll(async () => { engine = new Engine({ port: 0 }); await engine.start(); }, 60000);
afterAll(async () => { await engine.close(); });

describe("Engine", () => {
  it("round trip: apply, save, reopen gives the same spec; file is uncompressed XML", async () => {
    const file = join(dir, "rt.drawio");
    await engine.applyPatch({ file, ops: [
      { op: "addNode", id: "a", label: "Alpha & <Beta>\nline2", shape: "ellipse" },
      { op: "addNode", id: "b", label: "B", shape: "note" },
      { op: "addEdge", id: "e", source: "a", target: "b", label: "uses" },
      { op: "pin", id: "a", pinned: true },
      { op: "layout", algorithm: "verticaltree" },
    ] });
    const spec1 = await engine.getSpec(file);
    await engine.save(file);
    const xml = readFileSync(file, "utf8");
    expect(xml).toContain("<mxGraphModel");
    expect(xml).toContain('id="a"');
    await engine.open(file); // reloads from disk
    expect(await engine.getSpec(file)).toEqual(spec1);
  });

  it("opens a hand written .drawio file", async () => {
    const file = join(dir, "hand.drawio");
    writeFileSync(file, `<mxfile><diagram id="p1" name="Main"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="n1" value="Hi" style="rounded=1;whiteSpace=wrap;html=1;" vertex="1" parent="1"><mxGeometry x="10" y="20" width="100" height="40" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>`);
    const spec = await engine.getSpec(file);
    expect(spec.pages[0]).toMatchObject({ id: "p1", name: "Main" });
    expect(spec.pages[0].nodes[0]).toMatchObject({ id: "n1", label: "Hi", shape: "rounded", geometry: { x: 10, y: 20, w: 100, h: 40 } });
  });

  it("screenshot returns a PNG and nothing left the machine", async () => {
    const file = join(dir, "shot.drawio");
    await engine.applyPatch({ file, ops: [{ op: "addNode", id: "a", label: "A" }] });
    const png = await engine.screenshot(file);
    expect(png.subarray(0, 4).toString("hex")).toBe("89504e47");
    expect(engine.blockedRequests).toEqual([]);
  });

  it("rejects an invalid patch without throwing", async () => {
    const r = await engine.applyPatch({ file: join(dir, "x.drawio"), ops: [] } as never);
    expect(r.ok).toBe(false);
  });

  it("lint: a clean diagram has no L0 errors and lint(file) equals the issues of the last patch", async () => {
    const file = join(dir, "lint.drawio");
    await engine.applyPatch({ file, ops: [{ op: "addNode", id: "a", label: "A" }] });
    const r = await engine.applyPatch({ file, ops: [{ op: "addNode", id: "b", label: "B" }] });
    expect(r.ok).toBe(true);
    expect(r.issues.filter((i) => i.rule.startsWith("L0.") && i.severity === "error")).toEqual([]);
    expect(await engine.lint(file)).toEqual(r.issues);
  });

  it("lint: an L0 issue in a loaded file is reported in issues without failing ok", async () => {
    const file = join(dir, "bad.drawio");
    writeFileSync(file, `<mxfile><diagram id="p1" name="Main"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="n1" value="Hi" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="10" y="20" width="100" height="40" as="geometry"/></mxCell><mxCell id="e1" edge="1" parent="1"><mxGeometry relative="1" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>`);
    const r = await engine.applyPatch({ file, ops: [{ op: "addNode", id: "n2", label: "x", geometry: { x: 300, y: 300 } }] });
    expect(r.ok).toBe(true);
    expect(r.issues.some((i) => i.rule === "L0.edge-unconnected")).toBe(true);
  });

  it.skipIf(!hasLintScene)("lint: L1 issues appear when lintScene exists (overlapping nodes)", async () => {
    const file = join(dir, "l1.drawio");
    const r = await engine.applyPatch({ file, ops: [
      { op: "addNode", id: "a", label: "A", geometry: { x: 0, y: 0 } },
      { op: "addNode", id: "b", label: "B", geometry: { x: 10, y: 10 } },
    ] });
    expect(r.ok).toBe(true);
    expect(r.issues.some((i) => i.rule.startsWith("L1."))).toBe(true);
  });

  it.skipIf(hasLintScene)("lint: without lintScene there are no L1 issues", async () => {
    const file = join(dir, "nol1.drawio");
    const r = await engine.applyPatch({ file, ops: [
      { op: "addNode", id: "a", label: "A", geometry: { x: 0, y: 0 } },
      { op: "addNode", id: "b", label: "B", geometry: { x: 10, y: 10 } },
    ] });
    expect(r.issues.some((i) => i.rule.startsWith("L1."))).toBe(false);
  });
});
