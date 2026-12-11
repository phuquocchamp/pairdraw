import { randomBytes } from "node:crypto";
import { unwatchFile, watchFile } from "node:fs";
import type { WebSocket } from "ws";
import type { Issue } from "@diagent/spec";
import type { DiffResult, EngineApi } from "./engine-api.ts";

// Live sync between the engine page (the authority) and tab editors.
//
// Protocol (JSON over WS /sync?file=<canonical path>)
//   tab -> daemon  {t:"hello"} | {t:"resync"}      full state request
//                  {t:"change", id, diff}           local edit as a drawio pages diff
//   daemon -> tab  {t:"full", xml, hash, rev, client, reason, issues, agent, status}
//                  {t:"diff", diff|null, hash, rev, from, id, source}   engine's resulting diff, "from" = client id
//                  {t:"issues", issues} {t:"agent", online, applying} {t:"status", state}
// Every change of a file runs in the daemon's per-file queue, so the order is total. A tab diff is applied to the engine
// page; the diff the engine page then reports (which includes its own winning values on a same-property conflict)
// goes to every tab, the sender included (it carries id, so the sender treats it as the ack).

type Client = { id: string; ws: WebSocket; file: string; ready: boolean };
type Serial = <T>(file: string, fn: () => Promise<T>) => Promise<T>;
type Meta = { source: "tab" | "agent" | "external"; from?: Client; id?: unknown };

export interface HubOptions {
  engine: EngineApi;
  serial: Serial;
  agentTtlMs: number;
  onActivity: () => void; // resets the daemon idle timer
}

export function createHub(opts: HubOptions) {
  const { engine, serial } = opts;
  const sync = engine.sync;
  const rooms = new Map<string, Set<Client>>();
  const revs = new Map<string, number>();
  const lintIssues = new Map<string, Issue[]>(); // latest Engine.lint result by file
  const status = new Map<string, string>();
  const applying = new Set<string>();
  const lastSeen = new Map<string, number>(); // MCP session -> ms
  const settleQueued = new Set<string>();
  const watched = new Set<string>();
  let lastOnline = false;

  const send = (c: Client, msg: object) => {
    if (c.ws.readyState === 1) c.ws.send(JSON.stringify(msg));
  };
  const room = (file: string) => [...(rooms.get(file) ?? [])].filter((c) => c.ready);
  const broadcast = (file: string, msg: object) => room(file).forEach((c) => send(c, msg));

  const agentOnline = () => {
    const now = Date.now();
    for (const t of lastSeen.values()) if (now - t < opts.agentTtlMs) return true;
    return false;
  };
  const agentMsg = (file: string) => ({ t: "agent", online: agentOnline(), applying: applying.has(file) });

  const timer = setInterval(() => {
    const on = agentOnline();
    if (on === lastOnline) return;
    lastOnline = on;
    for (const file of rooms.keys()) broadcast(file, agentMsg(file));
  }, Math.max(50, Math.min(1000, opts.agentTtlMs / 4)));
  timer.unref();

  function setStatus(file: string, state: string) {
    status.set(file, state);
    broadcast(file, { t: "status", state });
  }

  async function pushIssues(file: string): Promise<Issue[]> {
    const issues = await engine.lint(file);
    lintIssues.set(file, issues);
    broadcast(file, { t: "issues", issues });
    return issues;
  }

  async function fullMsg(file: string, c: Client, reason: string) {
    const snap = await sync!.snapshot(file);
    const issues = lintIssues.get(file) ?? (await engine.lint(file).catch(() => []));
    lintIssues.set(file, issues);
    return { t: "full", ...snap, rev: revs.get(file) ?? 0, client: c.id, reason, issues, agent: agentMsg(file), status: status.get(file) ?? "saved" };
  }

  // After any mutation of the engine page (call inside the file's queue): report the engine's diff to the tabs.
  async function publish(file: string, r: DiffResult, meta: Meta) {
    if (r.reloaded) {
      for (const c of room(file)) send(c, await fullMsg(file, c, meta.source === "external" ? "external" : "reload"));
      return;
    }
    if (r.diff !== null) revs.set(file, (revs.get(file) ?? 0) + 1);
    const msg = { t: "diff", diff: r.diff, hash: r.hash, rev: revs.get(file) ?? 0, from: meta.from?.id ?? null, id: meta.id ?? null, source: meta.source };
    for (const c of room(file)) if (r.diff !== null || c === meta.from) send(c, msg);
  }

  async function afterMutation(file: string, meta: Meta) {
    if (sync) await publish(file, await sync.takeDiff(file), meta);
  }

  // Saves (when asked) and lints once the burst of changes is applied. Coalesced: one queued run covers every change before it.
  function scheduleSettle(file: string, save: boolean) {
    if (!sync || settleQueued.has(file)) return;
    settleQueued.add(file);
    if (save) setStatus(file, "saving");
    void serial(file, async () => {
      settleQueued.delete(file);
      try {
        if (save) await sync.save(file);
        await pushIssues(file);
        if (!settleQueued.has(file)) setStatus(file, "saved");
      } catch (e: any) {
        if (/changed on disk/.test(e?.message ?? "")) await reload(file);
        else setStatus(file, "saved");
      }
    }).catch(() => {});
  }

  // Runs in the file's queue. Engine reloads when the file differs from what it last read or wrote.
  async function reload(file: string) {
    if (!sync) return;
    try {
      if (!(await sync.reloadIfChanged(file))) return;
    } catch {
      setStatus(file, "changed-on-disk"); // unparseable external content: keep the engine's, sticky until the next save
      return;
    }
    await afterMutation(file, { source: "external" });
    await pushIssues(file).catch(() => {});
    setStatus(file, "saved");
  }

  function watch(file: string) {
    if (!sync || watched.has(file)) return;
    watched.add(file);
    watchFile(file, { interval: 150, persistent: false }, () => {
      void serial(file, () => reload(file)).catch(() => {});
    });
  }

  function attach(ws: WebSocket, file: string) {
    const c: Client = { id: randomBytes(6).toString("hex"), ws, file, ready: false };
    if (!rooms.has(file)) rooms.set(file, new Set());
    rooms.get(file)!.add(c);
    watch(file);
    const hello = (reason: string) =>
      serial(file, async () => {
        const msg = await fullMsg(file, c, reason);
        c.ready = true;
        send(c, msg);
      }).catch(() => ws.close());
    ws.on("message", (data) => {
      opts.onActivity();
      let m: any;
      try {
        m = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (!m || typeof m !== "object") return;
      if (m.t === "hello" || m.t === "resync") void hello(m.t);
      else if (m.t === "change" && c.ready && m.diff && typeof m.diff === "object") {
        void serial(file, async () => {
          const r = await sync!.applyDiff(file, m.diff);
          await publish(file, r, { source: "tab", from: c, id: m.id });
          if (r.error) send(c, await fullMsg(file, c, "error"));
          scheduleSettle(file, true);
        }).catch(() => hello("error"));
      }
    });
    ws.on("error", () => {});
    ws.on("close", () => {
      rooms.get(file)?.delete(c);
      if (rooms.get(file)?.size === 0) rooms.delete(file);
    });
  }

  return {
    enabled: sync !== undefined,
    attach,
    watch,
    afterMutation,
    scheduleSettle,
    touchAgent(session: string) {
      lastSeen.set(session, Date.now());
      if (!lastOnline) {
        lastOnline = true;
        for (const file of rooms.keys()) broadcast(file, agentMsg(file));
      }
    },
    agentOnline,
    // Marks an agent patch in progress for the tabs of the file (the pill pulses).
    async applyingPatch<T>(file: string, fn: () => Promise<T>): Promise<T> {
      applying.add(file);
      broadcast(file, agentMsg(file));
      try {
        return await fn();
      } finally {
        applying.delete(file);
        broadcast(file, agentMsg(file));
      }
    },
    clients: () => [...rooms.values()].reduce((n, s) => n + s.size, 0),
    close() {
      clearInterval(timer);
      for (const f of watched) unwatchFile(f);
      for (const s of rooms.values()) for (const c of s) c.ws.terminate();
    },
  };
}
