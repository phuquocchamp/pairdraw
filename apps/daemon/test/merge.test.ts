import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cellsOf, launch, openTab, startLive, tabHash, tmpDir, until, type LiveEngine } from "./live-helpers.ts";

const dir = realpathSync(tmpDir("merge"));
let browser: Browser;
let live: Awaited<ReturnType<typeof startLive>>;
let slowSave = 0; // ms the next saves wait, so a disk write can land between a tab edit and its save
beforeAll(async () => {
  browser = await launch();
  live = await startLive(4832, {
    wrap: (e): LiveEngine => ({ ...e, sync: { ...e.sync!, save: async (f) => { if (slowSave) await new Promise((r) => setTimeout(r, slowSave)); return e.sync!.save(f); } } }),
  });
});
afterAll(async () => {
  await browser?.close();
  await live?.stop();
});

const XML = (cells: string) =>
  `<mxfile><diagram id="p1" name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel></diagram></mxfile>`;
const node = (id: string, label: string, x: number, y: number) =>
  `<mxCell id="${id}" value="${label}" style="rounded=1;whiteSpace=wrap;html=1;" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="120" height="60" as="geometry"/></mxCell>`;

describe("disk change racing an unsaved tab edit", () => {
  it("keeps both: the tab edit and the external change end up in the engine, the tabs and the file", async () => {
    const file = join(dir, "race.drawio");
    writeFileSync(file, XML(node("a", "Alpha", 40, 40) + node("b", "Beta", 240, 40)));
    const t = await openTab(browser, live.daemon, file);
    slowSave = 800;
    await t.page.evaluate(() => {
      const g = (window as any).pairdrawSync.ui.editor.graph;
      g.model.setValue(g.model.getCell("a"), "Alpha (tab)");
    });
    await new Promise((r) => setTimeout(r, 300)); // the edit reached the engine; its save is waiting
    writeFileSync(file, XML(node("a", "Alpha", 40, 40) + node("b", "Beta (disk)", 240, 40) + node("c", "Gamma (disk)", 440, 40)));
    slowSave = 0;

    const want = [{ id: "a", value: "Alpha (tab)" }, { id: "b", value: "Beta (disk)" }, { id: "c", value: "Gamma (disk)" }];
    const cells = await until(() => cellsOf(t.page), (c) => JSON.stringify(c.map(({ id, value }) => ({ id, value }))) === JSON.stringify(want), 8000);
    expect(cells.map(({ id, value }) => ({ id, value }))).toEqual(want);
    const text = await until(() => readFileSync(file, "utf8"), (x) => x.includes("Alpha (tab)") && x.includes("Gamma (disk)"), 8000);
    expect(text).toContain("Alpha (tab)");
    expect(text).toContain("Beta (disk)");
    expect(text).toContain("Gamma (disk)");
    const engineHash = await live.engine.sync!.snapshot(file).then((s) => s.hash);
    expect(await until(() => tabHash(t.page), (h) => h === engineHash)).toBe(engineHash);
    await t.context.close();
  });

  it("without unsaved changes an external rewrite still replaces the content (no merge)", async () => {
    const file = join(dir, "plain.drawio");
    writeFileSync(file, XML(node("a", "old", 40, 40)));
    const t = await openTab(browser, live.daemon, file);
    writeFileSync(file, XML(node("z", "new", 60, 60)));
    const cs = await until(() => cellsOf(t.page), (c) => c.length === 1 && c[0].id === "z", 5000);
    expect(cs.map((c) => c.id)).toEqual(["z"]);
    await t.context.close();
  });
});
