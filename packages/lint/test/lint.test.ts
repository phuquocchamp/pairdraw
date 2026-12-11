import { describe, it, expect } from "vitest";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";
import { MAX_INFLATED_BYTES, lintFile, lintXml } from "../src/index.ts";

const fx = (n: string) => fileURLToPath(new URL(`../../../test/fixtures/lint/${n}`, import.meta.url));
const rules = async (n: string) => (await lintFile(fx(n))).map((i) => i.rule);

describe("L0 rules, one fixture each", () => {
  const cases: [string, string[]][] = [
    ["valid.drawio", []],
    ["bare-model.drawio", []],
    ["compressed.drawio", []],
    ["real-world.drawio", []],
    ["invalid-xml.drawio", ["L0.invalid-xml"]],
    ["missing-root-cells.drawio", ["L0.missing-root-cells"]],
    ["duplicate-id.drawio", ["L0.duplicate-id"]],
    ["missing-parent.drawio", ["L0.missing-parent"]],
    ["unknown-parent.drawio", ["L0.unknown-parent"]],
    ["dangling-edge.drawio", ["L0.dangling-edge"]],
    ["edge-unconnected.drawio", ["L0.edge-unconnected"]],
    ["vertex-no-geometry.drawio", ["L0.vertex-no-geometry"]],
    ["parent-cycle.drawio", ["L0.parent-cycle"]],
    ["edge-to-edge.drawio", ["L0.edge-to-edge"]],
    ["compressed-broken.drawio", ["L0.unknown-parent"]],
  ];
  for (const [file, expected] of cases) {
    it(`${file} -> ${expected.join(",") || "no issues"}`, async () => {
      expect(await rules(file)).toEqual(expected);
    });
  }
});

describe("details", () => {
  it("severities and ids", async () => {
    const dup = (await lintFile(fx("duplicate-id.drawio")))[0];
    expect(dup).toMatchObject({ severity: "error", ids: ["a"], page: "Page-1" });
    expect(dup.hint).toBeTruthy();
    expect((await lintFile(fx("edge-unconnected.drawio")))[0].severity).toBe("warning");
    expect((await lintFile(fx("vertex-no-geometry.drawio")))[0].severity).toBe("warning");
    expect((await lintFile(fx("edge-to-edge.drawio")))[0]).toMatchObject({ severity: "warning", ids: ["e2", "e1"] });
    expect((await lintFile(fx("dangling-edge.drawio")))[0].ids).toEqual(["e1", "ghost"]);
    expect((await lintFile(fx("parent-cycle.drawio")))[0].ids.sort()).toEqual(["a", "b"]);
  });

  it("duplicate ids are per page, and pages are reported by name", () => {
    const m = (body: string) => `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${body}</root></mxGraphModel>`;
    const cell = `<mxCell id="a" vertex="1" parent="1"><mxGeometry as="geometry"/></mxCell>`;
    const ok = `<mxfile><diagram id="p1" name="One">${m(cell)}</diagram><diagram id="p2" name="Two">${m(cell)}</diagram></mxfile>`;
    expect(lintXml(ok)).toEqual([]);
    const bad = `<mxfile><diagram id="p1" name="One">${m(cell)}</diagram><diagram id="p2" name="Two">${m(cell + cell)}</diagram></mxfile>`;
    const issues = lintXml(bad);
    expect(issues.map((i) => i.rule)).toEqual(["L0.duplicate-id"]);
    expect(issues[0].page).toBe("Two");
  });

  it("cell 1 with wrong parent is a root-cell error", () => {
    const xml = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="1"/></root></mxGraphModel>`;
    expect(lintXml(xml).map((i) => i.rule)).toContain("L0.missing-root-cells");
  });

  it("non-drawio root element is invalid", () => {
    expect(lintXml("<html/>").map((i) => i.rule)).toEqual(["L0.invalid-xml"]);
  });
});

describe("perf", () => {
  it("2000-cell diagram lints in < 200 ms", () => {
    let body = "";
    for (let i = 0; i < 1000; i++) body += `<mxCell id="n${i}" value="Node ${i}" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="${i * 10}" y="0" width="80" height="40" as="geometry"/></mxCell>`;
    for (let i = 0; i < 999; i++) body += `<mxCell id="e${i}" edge="1" source="n${i}" target="n${i + 1}" parent="1"><mxGeometry relative="1" as="geometry"/></mxCell>`;
    const xml = `<mxfile><diagram id="p" name="Big"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${body}</root></mxGraphModel></diagram></mxfile>`;
    lintXml(xml); // warm up the JIT, as a long-lived hook process would not
    const runs: number[] = [];
    for (let k = 0; k < 5; k++) {
      const t = performance.now();
      const issues = lintXml(xml);
      runs.push(performance.now() - t);
      expect(issues).toEqual([]);
    }
    const best = Math.min(...runs);
    console.log(`perf 2001 cells: runs ms = ${runs.map((r) => r.toFixed(1)).join(", ")}`);
    expect(best).toBeLessThan(200);
  });

  it("first (cold) run is also under 200 ms", () => {
    let body = "";
    for (let i = 0; i < 2000; i++) body += `<mxCell id="c${i}" vertex="1" parent="1"><mxGeometry as="geometry"/></mxCell>`;
    const xml = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${body}</root></mxGraphModel>`;
    const t = performance.now();
    lintXml(xml);
    const ms = performance.now() - t;
    console.log(`perf 2002 cells: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(200);
  });
});

describe("compressed page limits", () => {
  const wrap = (data: Buffer) => `<mxfile><diagram id="p" name="p">${data.toString("base64")}</diagram></mxfile>`;
  it("a small zip bomb page gives L0.invalid-xml instead of inflating without limit", () => {
    // ~60 KB of deflate expands to more than MAX_INFLATED_BYTES
    const bomb = deflateRawSync(Buffer.alloc(MAX_INFLATED_BYTES + 1024 * 1024, 0x20));
    expect(bomb.length).toBeLessThan(200_000);
    const t0 = Date.now();
    const issues = lintXml(wrap(bomb));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ rule: "L0.invalid-xml", severity: "error", page: "p" });
    expect(issues[0].message).toMatch(/larger than 50 MB/);
    expect(Date.now() - t0).toBeLessThan(5000);
  });
  it("a normal compressed page still lints", () => {
    const xml = encodeURIComponent('<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>');
    expect(lintXml(wrap(deflateRawSync(Buffer.from(xml))))).toEqual([]);
  });
});
