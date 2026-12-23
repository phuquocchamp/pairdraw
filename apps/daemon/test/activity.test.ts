import { mkdirSync, mkdtempSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { connect } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { startDaemon, type Daemon } from "../src/daemon.ts";
import { FakeEngine, type EngineApi } from "../src/engine-api.ts";
import { createActivity, diffSummary, patchSummary, MAX_ENTRIES } from "../src/activity.ts";
import { tempHome } from "./helpers.ts";

const open: Daemon[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((d) => d.close()));
});

// FakeEngine plus a stub tab sync, so the hub accepts WebSocket tabs.
function syncEngine(): EngineApi {
  const e = new FakeEngine();
  return Object.assign(e, {
    sync: {
      snapshot: async () => ({ xml: "<mxfile/>", hash: "h" }),
      takeDiff: async () => ({ diff: null, hash: "h", reloaded: false }),
      applyDiff: async (_f: string, diff: any) => (diff?.boom ? { diff: null, hash: "h", reloaded: false, error: "bad diff" } : { diff, hash: "h", reloaded: false }),
      reloadIfChanged: async () => false,
      replace: async () => {},
      save: async () => {},
    },
  });
}

async function start() {
  const home = tempHome();
  const d = await startDaemon({ engine: syncEngine(), home, httpPort: 0 });
  if (!d) throw new Error("daemon did not start");
  open.push(d);
  const dir = realpathSync(mkdtempSync(join(realpathSync(tempHome()), "f")));
  mkdirSync(dir, { recursive: true });
  return { d, file: join(dir, "a.drawio") };
}

async function rpc(path: string) {
  const s = connect(path);
  await new Promise((res, rej) => (s.once("connect", res), s.once("error", rej)));
  let buf = "";
  const waiting = new Map<number, (m: any) => void>();
  s.setEncoding("utf8").on("data", (c: string) => {
    buf += c;
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const m = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      waiting.get(m.id)?.(m);
    }
  });
  let n = 0;
  return {
    call: (method: string, params: object) => new Promise<any>((res) => (waiting.set(++n, res), s.write(JSON.stringify({ id: n, method, params }) + "\n"))),
    close: () => s.destroy(),
  };
}

// A tab: collects every message after connecting.
async function tab(d: Daemon, file: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${d.httpPort}/sync?file=${encodeURIComponent(file)}`, { headers: { authorization: `Bearer ${d.token}` } });
  const msgs: any[] = [];
  ws.on("message", (m) => msgs.push(JSON.parse(m.toString())));
  await new Promise((res, rej) => (ws.once("open", res), ws.once("error", rej)));
  ws.send(JSON.stringify({ t: "hello" }));
  await until(() => msgs.some((m) => m.t === "full"));
  return { ws, msgs };
}
async function until(fn: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!fn() && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
  if (!fn()) throw new Error("timed out");
}
const entries = (msgs: any[]) => msgs.filter((m) => m.t === "activity").map((m) => m.entry);

describe("summaries", () => {
  it("patch: counts per op kind, layout by algorithm, ids capped at 500", () => {
    const ops: any[] = [
      ...Array.from({ length: 5 }, (_, i) => ({ op: "addNode", id: `n${i}`, label: "x" })),
      ...Array.from({ length: 3 }, (_, i) => ({ op: "update", id: `n${i}`, label: "y" })),
      { op: "layout", algorithm: "verticalflow" },
      { op: "remove", id: "gone" },
    ];
    const s = patchSummary({ file: "/x.drawio", ops });
    expect(s.summary).toBe("addNode 5, update 3, layout verticalflow, remove 1");
    expect(s.ids).toEqual(["n0", "n1", "n2", "n3", "n4", "gone"]);
    expect(s.changes).toEqual({ added: ["n0", "n1", "n2", "n3", "n4"], updated: ["n0", "n1", "n2"], removed: ["gone"] });
    const many = patchSummary({ ops: Array.from({ length: 600 }, (_, i) => ({ op: "addNode", id: `c${i}` })) });
    expect(many.ids).toHaveLength(500);
    const log = createActivity(() => {});
    log.begin("/x.drawio", { source: "mcp", tool: "patch_diagram", ...many })({ ok: true });
    expect(log.backlog("/x.drawio")[0].changes!.added).toHaveLength(500);
    expect(patchSummary({ ops: "nope" }).summary).toBe("");
  });

  it("tab diff: inserts, updates, removals and their ids", () => {
    const d = diffSummary({ u: { p1: { cells: { i: [{ id: "a" }, { id: "b" }], u: { c: {} }, r: ["d"] } } } });
    expect(d).toEqual({ summary: "add 2, update 1, remove 1", ids: ["a", "b", "d", "c"], changes: { added: ["a", "b"], updated: ["c"], removed: ["d"] } });
    expect(diffSummary(null).summary).toBe("page change");
  });
});

describe("ring buffer", () => {
  it("keeps the newest 200 finished entries per file and truncates long text", () => {
    const sent: any[] = [];
    const a = createActivity((f, m) => sent.push([f, m]));
    for (let i = 0; i < MAX_ENTRIES + 25; i++) a.begin("/f1.drawio", { source: "mcp", tool: "add_note", summary: `n${i}` })({ ok: true });
    a.begin("/f2.drawio", { source: "mcp", tool: "add_note", summary: "other" })({ ok: true });
    const log = a.backlog("/f1.drawio");
    expect(log).toHaveLength(MAX_ENTRIES);
    expect(log[0].summary).toBe("n25");
    expect(log.at(-1)!.summary).toBe(`n${MAX_ENTRIES + 24}`);
    expect(a.backlog("/f2.drawio")).toHaveLength(1);
    const long = a.begin("/f2.drawio", { source: "mcp", tool: "add_note", summary: "x".repeat(500) });
    expect(a.backlog("/f2.drawio").at(-1)!.pending).toBe(true); // in flight entries are in the backlog too
    long({ ok: false, error: "e".repeat(1000) });
    const e = a.backlog("/f2.drawio").at(-1)!;
    expect(e.summary.length).toBe(120);
    expect(e.error!.length).toBe(300);
  });
});

describe("daemon recording", () => {
  it("records each RPC with client, session, tool, summary, ids and duration; never XML, token or URL", async () => {
    const { d, file } = await start();
    const c = await rpc(d.socketPath);
    const base = { file, session: "sess-1", client: "claude-code" };
    await c.call("patch", { ...base, ops: [{ op: "addNode", id: "a", label: "<mxCell>SECRET-XML</mxCell>" }, { op: "addNode", id: "b", label: "B" }, { op: "layout" }] });
    await c.call("getSpec", base);
    await c.call("screenshot", base);
    await c.call("addNote", { ...base, text: "n".repeat(300), ids: ["a"] });
    await c.call("clearNotes", base);
    const url = (await c.call("openUrl", base)).result.url;
    const bad = await c.call("addNote", { ...base, text: "   " }); // rejected by the hub
    expect(bad.error).toBeTruthy();
    await c.call("patch", { file, ops: [] }); // fails validation, no client given

    const t = await tab(d, file);
    const backlog: any[] = t.msgs.find((m) => m.t === "full").activity;
    expect(backlog.map((e) => [e.tool, e.ok])).toEqual([
      ["patch_diagram", true], ["get_diagram", true], ["screenshot", true], ["add_note", true], ["clear_notes", true], ["open_in_editor", true], ["add_note", false], ["patch_diagram", false],
    ]);
    expect(backlog[0]).toMatchObject({ source: "mcp", client: "claude-code", session: "sess-1", summary: "addNode 2, layout verticalflow", ids: ["a", "b"], changes: { added: ["a", "b"], updated: [], removed: [] }, pending: false });
    expect(typeof backlog[0].ms).toBe("number");
    expect(backlog[1].summary).toBe("2 nodes, 0 edges");
    expect(backlog[3].summary).toHaveLength(120);
    expect(backlog[3].ids).toEqual(["a"]);
    expect(backlog[6].error).toMatch(/text is required/);
    expect(backlog[7].client).toBe("mcp"); // fallback
    const dump = JSON.stringify(backlog);
    expect(dump).not.toContain("SECRET-XML");
    expect(dump).not.toContain(d.token);
    expect(dump).not.toContain(url);
    expect(dump).not.toContain("code=");
    expect(dump).not.toContain("iVBOR"); // no image data
    t.ws.close();
    c.close();
  });

  it("broadcasts start and end of a call to the tabs of that file only, and tab edits as source tab", async () => {
    const { d, file } = await start();
    const other = join(file, "..", "other.drawio");
    const t1 = await tab(d, file);
    const t2 = await tab(d, other);
    const c = await rpc(d.socketPath);
    await c.call("patch", { file, client: "cursor", ops: [{ op: "addNode", id: "a", label: "A" }] });
    await until(() => entries(t1.msgs).length >= 2);
    const [start_, end] = entries(t1.msgs);
    expect(start_).toMatchObject({ pending: true, ms: null, ok: null, client: "cursor", tool: "patch_diagram" });
    expect(end).toMatchObject({ id: start_.id, pending: false, ok: true });
    expect(entries(t2.msgs)).toHaveLength(0);

    t1.ws.send(JSON.stringify({ t: "change", id: "x:1", diff: { u: { p1: { cells: { u: { a: {} } } } } } }));
    t1.ws.send(JSON.stringify({ t: "change", id: "x:2", diff: { boom: true } }));
    await until(() => entries(t1.msgs).filter((e) => e.source === "tab" && !e.pending).length >= 2);
    const edits = entries(t1.msgs).filter((e) => e.source === "tab" && !e.pending);
    expect(edits[0]).toMatchObject({ client: "tab", tool: "edit", summary: "update 1", ids: ["a"], ok: true });
    expect(edits[1]).toMatchObject({ ok: false, error: "bad diff" });

    // a tab that connects later gets the backlog with its first sync
    const t3 = await tab(d, file);
    const backlog: any[] = t3.msgs.find((m) => m.t === "full").activity;
    expect(backlog.map((e) => e.tool)).toEqual(["patch_diagram", "edit", "edit"]);
    for (const t of [t1, t2, t3]) t.ws.close();
    c.close();
  });
});

describe("persistence across a daemon restart", () => {
  it("keeps notes and finished activity of a file, owner-only, and drops malformed saved state", async () => {
    const home = tempHome();
    const dir = realpathSync(mkdtempSync(join(realpathSync(tempHome()), "f")));
    const file = join(dir, "a.drawio");
    const d1 = (await startDaemon({ engine: syncEngine(), home, httpPort: 0 }))!;
    const c = await rpc(d1.socketPath);
    const base = { file, session: "s", client: "claude-code" };
    await c.call("patch", { ...base, ops: [{ op: "addNode", id: "a", label: "A" }] });
    await c.call("addNote", { ...base, text: "kept across restarts", ids: ["a"], level: "warning" });
    c.close();
    await d1.close(); // flushes the debounced write

    const saved = readdirSync(join(home, "state"));
    expect(saved).toHaveLength(1);
    expect(statSync(join(home, "state", saved[0])).mode & 0o777).toBe(0o600);

    const d2 = (await startDaemon({ engine: syncEngine(), home, httpPort: 0 }))!;
    open.push(d2);
    const t = await tab(d2, file);
    const full = t.msgs.find((m) => m.t === "full");
    expect(full.notes).toMatchObject([{ text: "kept across restarts", ids: ["a"], level: "warning" }]);
    expect(full.activity.map((e: any) => e.tool)).toEqual(["patch_diagram", "add_note"]);
    expect(full.activity.every((e: any) => e.pending === false)).toBe(true);
    t.ws.close();

    // A note added after the restart goes after the saved ones; clear_notes is saved too.
    const c2 = await rpc(d2.socketPath);
    expect((await c2.call("addNote", { ...base, text: "second" })).result.count).toBe(2);
    await c2.call("clearNotes", base);
    c2.close();
    await d2.close();
    open.splice(open.indexOf(d2), 1);
    const d3 = (await startDaemon({ engine: syncEngine(), home, httpPort: 0 }))!;
    open.push(d3);
    const t3 = await tab(d3, file);
    const full3 = t3.msgs.find((m) => m.t === "full");
    expect(full3.notes).toEqual([]);
    expect(full3.activity.map((e: any) => e.tool)).toEqual(["patch_diagram", "add_note", "add_note", "clear_notes"]);
    t3.ws.close();

    // Garbage in a state file is ignored, not trusted.
    const stateOf = (f: string) => join(home, "state", createHash("sha256").update(f).digest("hex").slice(0, 32) + ".json");
    const bad1 = join(dir, "b.drawio"), bad2 = join(dir, "c.drawio");
    writeFileSync(stateOf(bad1), "{not json");
    writeFileSync(stateOf(bad2), JSON.stringify({ file: bad2, notes: [{ id: 1, text: {} }, { id: "n", text: "fine", at: 1, ids: [1, "x"] }], activity: "nope" }));
    const d3c = await rpc(d3.socketPath);
    expect((await d3c.call("addNote", { file: bad1, text: "ok" })).result.count).toBe(1);
    expect((await d3c.call("addNote", { file: bad2, text: "ok" })).result.count).toBe(2); // only the well-formed saved note survives
    d3c.close();
  });
});
