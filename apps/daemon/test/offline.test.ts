import { mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import type { Browser } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDaemon, type Daemon } from "../src/daemon.ts";
import { createEngine } from "../src/engine.ts";
import { cellsOf, launch, openTab, SCRATCH, tabHash, tmpDir, until, type LiveEngine } from "./live-helpers.ts";

const PORT = 4833;
const dir = realpathSync(tmpDir("off"));
let browser: Browser;
let engine: LiveEngine;
let daemon: Daemon | null = null;
const home = mkdtempSync(join(SCRATCH, "h"));
const start = async () => (daemon = await startDaemon({ engine, home, httpPort: PORT }));
beforeAll(async () => {
  browser = await launch();
  engine = await createEngine({ port: 0 });
});
afterAll(async () => {
  await browser?.close();
  await daemon?.close();
  await engine?.close();
});

const XML = (cells: string) =>
  `<mxfile><diagram id="p1" name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel></diagram></mxfile>`;
const node = (id: string, label: string, x: number, y: number) =>
  `<mxCell id="${id}" value="${label}" style="rounded=1;whiteSpace=wrap;html=1;" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="120" height="60" as="geometry"/></mxCell>`;

async function rpc(path: string, method: string, params: object) {
  const s = connect(path);
  await new Promise((res, rej) => (s.once("connect", res), s.once("error", rej)));
  return new Promise<any>((res) => {
    let buf = "";
    s.setEncoding("utf8").on("data", (c: string) => {
      buf += c;
      if (buf.includes("\n")) (s.destroy(), res(JSON.parse(buf)));
    });
    s.write(JSON.stringify({ id: 1, method, params }) + "\n");
  });
}

describe("tab edits while the daemon is away", () => {
  it("are kept, sent after the restart, merged with what the agent did meanwhile, and saved", async () => {
    const file = join(dir, "off.drawio");
    writeFileSync(file, XML(node("a", "Alpha", 40, 40) + node("b", "Beta", 240, 40)));
    await start();
    const t = await openTab(browser, daemon!, file);

    await daemon!.close(); // e.g. a plugin update or idle exit
    daemon = null;
    await until(() => t.page.evaluate(() => (window as any).pairdrawSync.status), (s) => s === "offline");
    await t.page.evaluate(() => {
      const g = (window as any).pairdrawSync.ui.editor.graph;
      g.model.setValue(g.model.getCell("a"), "Alpha (offline)");
      const v = g.insertVertex(g.getDefaultParent(), "off1", "Made offline", 40, 200, 120, 60);
      g.model.remove(g.model.getCell("b"));
      return v.id;
    });
    expect(await t.page.evaluate(() => (window as any).pairdrawSync.status)).toBe("offline");

    await start(); // same home: the tab's session cookie is still valid
    expect(statSync(join(home, "run", "sessions.json")).mode & 0o777).toBe(0o600);
    const r = await rpc(daemon!.socketPath, "patch", { file, ops: [{ op: "addNode", id: "ag", label: "Agent while offline", geometry: { x: 300, y: 200, w: 120, h: 60 } }] });
    expect(r.result.ok).toBe(true);

    const want = ["a:Alpha (offline)", "ag:Agent while offline", "off1:Made offline"];
    const cells = await until(() => cellsOf(t.page), (c) => c.map((x) => `${x.id}:${x.value}`).join() === want.join(), 10_000);
    expect(cells.map((x) => `${x.id}:${x.value}`)).toEqual(want);
    const text = await until(() => readFileSync(file, "utf8"), (x) => x.includes("Made offline") && !x.includes('id="b"'), 8000);
    expect(text).toContain("Alpha (offline)");
    expect(text).toContain("Agent while offline");
    expect(text).not.toContain('id="b"');
    const h = (await engine.sync!.snapshot(file)).hash;
    expect(await until(() => tabHash(t.page), (x) => x === h)).toBe(h);
    expect(await t.page.evaluate(() => (window as any).pairdrawSync.stats.rebased)).toBe(1);
    expect(await until(() => t.page.evaluate(() => (window as any).pairdrawSync.status), (s) => s === "saved")).toBe("saved");
    await t.context.close();
  });

  it("a reconnect with no offline edits sends nothing back", async () => {
    const file = join(dir, "quiet.drawio");
    writeFileSync(file, XML(node("a", "Alpha", 40, 40)));
    if (!daemon) await start();
    const t = await openTab(browser, daemon!, file);
    await daemon!.close();
    await until(() => t.page.evaluate(() => (window as any).pairdrawSync.status), (s) => s === "offline");
    await start();
    await until(() => t.page.evaluate(() => (window as any).pairdrawSync.stats.fulls), (n) => n >= 2, 8000);
    const s = await t.page.evaluate(() => (window as any).pairdrawSync.stats);
    expect(s.rebased).toBe(0);
    expect(s.sent).toBe(0);
    await t.context.close();
  });
});
