import { randomBytes } from "node:crypto";
import { unwatchFile, watchFile } from "node:fs";
import type { WebSocket } from "ws";
import { createActivity, diffSummary } from "./activity.ts";
import type { DiffResult, EngineApi } from "./engine-api.ts";
import type { StateStore } from "./state.ts";

// Live sync between the engine page (the authority) and tab editors.
//
// Protocol (JSON over WS /sync?file=<canonical path>)
//   tab -> daemon  {t:"hello"} | {t:"resync"}      full state request
//                  {t:"change", id, diff}           local edit as a drawio pages diff
//                  {t:"selection", page, ids}       the user's current selection (get_selection)
//                  {t:"request", text, ids, page}   a request for the agent, typed on the canvas (get_requests)
//                  {t:"create", id, template, folder, name}   a new diagram from a template (the sidebar's New dialog)
//   daemon -> tab  {t:"full", xml, hash, rev, client, reason, notes, agent, status}
//                  {t:"diff", diff|null, hash, rev, from, id, source}   engine's resulting diff, "from" = client id
//                  {t:"notes", notes} {t:"requests", requests} {t:"agent", online, applying} {t:"status", state}
//                  {t:"activity", entry}   an activity entry started or finished (same id: replace); "full" carries the backlog
//                  {t:"created", id, file|error}     answer to "create"
//                  {t:"diagrams", open, recent, templates}   every file open in a tab, the files with a history, and the
//                                 templates of the New dialog (left sidebar);
//                                 sent after "full" and to every tab when a tab comes or goes, notes, requests or a version change
// Every change of a file runs in the daemon's per-file queue, so the order is total. A tab diff is applied to the engine
// page; the diff the engine page then reports (which includes its own winning values on a same-property conflict)
// goes to every tab, the sender included (it carries id, so the sender treats it as the ack).

type Client = { id: string; ws: WebSocket; file: string; ready: boolean };
type Serial = <T>(file: string, fn: () => Promise<T>) => Promise<T>;
export type Note = { id: string; text: string; ids: string[]; level: "info" | "warning"; at: number; request?: string };
// A request typed on the canvas: open until an agent takes it with get_requests, done once a note answers it.
export type Request = { id: string; text: string; ids: string[]; page: string | null; at: number; status: "open" | "taken" | "done" };
const MAX_REQUESTS = 50;
const MAX_REQUEST_TEXT = 2000;
const MAX_NOTES = 50;
const MAX_NOTE_TEXT = 500;
type Meta = { source: "tab" | "agent" | "external"; from?: Client; id?: unknown };

export interface HubOptions {
  engine: EngineApi;
  serial: Serial;
  agentTtlMs: number;
  onActivity: () => void; // resets the daemon idle timer
  store?: StateStore; // keeps notes and the activity log across daemon restarts
  onWatch?: (file: string) => void; // first time the daemon looks at a file
  onSaved?: (file: string, author: "tab" | "external") => void; // the file on disk changed: tab edits saved, or an outside write loaded
  known?: () => KnownFile[]; // files with a version history, for the "diagrams" message
  templates?: () => { id: string; name: string; thumb: string | null }[];
  create?: (template: unknown, folder: unknown, name: unknown) => string; // writes a new diagram, returns its path or throws
}
export type KnownFile = { file: string; created: number; by: string; changed: number };
const MAX_RECENT = 50;

export function createHub(opts: HubOptions) {
  const { engine, serial } = opts;
  const sync = engine.sync;
  const rooms = new Map<string, Set<Client>>();
  const revs = new Map<string, number>();
  const notes = new Map<string, Note[]>(); // agent notes by file, oldest first
  const requests = new Map<string, Request[]>(); // canvas requests by file, oldest first
  const status = new Map<string, string>();
  const applying = new Set<string>();
  const lastSeen = new Map<string, number>(); // MCP session -> ms
  const settleQueued = new Set<string>();
  const watched = new Set<string>();
  const selections = new Map<Client, { page: string | null; ids: string[]; at: number }>();
  let lastOnline = false;

  const send = (c: Client, msg: object) => {
    if (c.ws.readyState === 1) c.ws.send(JSON.stringify(msg));
  };
  const room = (file: string) => [...(rooms.get(file) ?? [])].filter((c) => c.ready);
  const broadcast = (file: string, msg: object) => room(file).forEach((c) => send(c, msg));
  const store = opts.store;
  const persist = (file: string) => store?.save(file, () => ({ notes: notes.get(file) ?? [], requests: requests.get(file) ?? [], activity: log.finished(file) }));
  const log = createActivity(broadcast, persist);
  const loaded = new Set<string>();
  // Saved notes and activity come back on the first use of a file after a restart.
  function load(file: string) {
    if (!store || loaded.has(file)) return;
    loaded.add(file);
    const s = store.load(file);
    if (!s) return;
    if (Array.isArray(s.notes) && !notes.has(file)) {
      const ok = s.notes.filter((n: any): n is Note => !!n && typeof n.id === "string" && typeof n.text === "string" && n.text.length <= MAX_NOTE_TEXT && typeof n.at === "number");
      const list = ok.slice(-MAX_NOTES).map((n) => ({ id: n.id, text: n.text, ids: Array.isArray(n.ids) ? n.ids.filter((i) => typeof i === "string").slice(0, 100) : [], level: n.level === "warning" ? "warning" as const : "info" as const, at: n.at }));
      if (list.length) notes.set(file, list);
    }
    if (Array.isArray(s.requests) && !requests.has(file)) {
      const ok = s.requests.filter((r: any): r is Request => !!r && typeof r.id === "string" && typeof r.text === "string" && r.text.length <= MAX_REQUEST_TEXT && typeof r.at === "number");
      const list = ok.slice(-MAX_REQUESTS).map((r) => ({
        id: r.id, text: r.text, ids: Array.isArray(r.ids) ? r.ids.filter((i) => typeof i === "string").slice(0, 500) : [], page: typeof r.page === "string" ? r.page : null, at: r.at,
        status: r.status === "taken" || r.status === "done" ? r.status : "open" as Request["status"],
      }));
      if (list.length) requests.set(file, list);
    }
    log.hydrate(file, s.activity);
  }
  const activity = {
    begin: (file: string, b: Parameters<typeof log.begin>[1]) => (load(file), log.begin(file, b)),
    backlog: (file: string) => (load(file), log.backlog(file)),
  };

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

  // The left sidebar's list, to every tab. Coalesced: a burst of changes sends one message.
  function diagramsMsg() {
    const open = [...rooms.keys()].filter((f) => room(f).length > 0).sort().map((f) => ({
      file: f,
      notes: (notes.get(f) ?? []).length,
      requests: (requests.get(f) ?? []).filter((r) => r.status === "open").length,
      applying: applying.has(f),
    }));
    const recent = (opts.known?.() ?? []).sort((a, b) => b.changed - a.changed).slice(0, MAX_RECENT);
    return { t: "diagrams", open, recent, templates: opts.templates?.() ?? [] };
  }
  let diagramsTimer: NodeJS.Timeout | null = null;
  function diagramsChanged() {
    if (diagramsTimer) return;
    diagramsTimer = setTimeout(() => {
      diagramsTimer = null;
      const msg = diagramsMsg();
      for (const f of rooms.keys()) broadcast(f, msg);
    }, 100);
    diagramsTimer.unref?.();
  }

  function setStatus(file: string, state: string) {
    status.set(file, state);
    broadcast(file, { t: "status", state });
  }

  async function fullMsg(file: string, c: Client, reason: string) {
    load(file);
    const snap = await sync!.snapshot(file);
    return { t: "full", ...snap, rev: revs.get(file) ?? 0, client: c.id, reason, notes: notes.get(file) ?? [], requests: requests.get(file) ?? [], activity: activity.backlog(file), agent: agentMsg(file), status: status.get(file) ?? "saved" };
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

  // Saves once the burst of tab changes is applied. Coalesced: one queued run covers every change before it.
  function scheduleSettle(file: string) {
    if (!sync || settleQueued.has(file)) return;
    settleQueued.add(file);
    setStatus(file, "saving");
    void serial(file, async () => {
      settleQueued.delete(file);
      try {
        await sync.save(file);
        opts.onSaved?.(file, "tab");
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
    let r: boolean | "merged";
    try {
      r = await sync.reloadIfChanged(file);
      if (!r) return;
      opts.onSaved?.(file, "external");
    } catch {
      setStatus(file, "changed-on-disk"); // unparseable external content: keep the engine's, sticky until the next save
      return;
    }
    await afterMutation(file, { source: "external" });
    if (r === "merged") scheduleSettle(file); // the merge holds unsaved tab edits: write it out
    else setStatus(file, "saved");
  }

  function watch(file: string) {
    if (!sync || watched.has(file)) return;
    watched.add(file);
    opts.onWatch?.(file);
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
        diagramsChanged();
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
      else if (m.t === "request" && c.ready && typeof m.text === "string" && m.text.trim() && m.text.length <= MAX_REQUEST_TEXT) {
        const ids = Array.isArray(m.ids) ? [...new Set<string>(m.ids.filter((i: unknown): i is string => typeof i === "string" && i.length > 0 && i.length <= 200))].slice(0, 500) : [];
        addRequest(file, { id: randomBytes(6).toString("hex"), text: m.text.trim(), ids, page: typeof m.page === "string" ? m.page : null, at: Date.now(), status: "open" });
      } else if (m.t === "create" && c.ready) {
        let out: { file?: string; error?: string };
        try {
          if (!opts.create) throw new Error("creating diagrams is not available");
          out = { file: opts.create(m.template, m.folder, m.name) };
        } catch (e: any) {
          out = { error: String(e?.message ?? e) };
        }
        send(c, { t: "created", id: typeof m.id === "string" ? m.id.slice(0, 64) : null, ...out });
      } else if (m.t === "selection" && Array.isArray(m.ids)) {
        const ids = [...new Set<string>(m.ids.filter((i: unknown): i is string => typeof i === "string" && i.length > 0 && i.length <= 200))].slice(0, 500);
        selections.set(c, { page: typeof m.page === "string" ? m.page : null, ids, at: Date.now() });
      }
      else if (m.t === "change" && c.ready && m.diff && typeof m.diff === "object") {
        const d = diffSummary(m.diff);
        const finish = activity.begin(file, { source: "tab", tool: "edit", summary: d.summary, ids: d.ids });
        void serial(file, async () => {
          const r = await sync!.applyDiff(file, m.diff);
          finish({ ok: !r.error, error: r.error });
          await publish(file, r, { source: "tab", from: c, id: m.id });
          if (r.error) send(c, await fullMsg(file, c, "error"));
          scheduleSettle(file);
        }).catch((e) => {
          finish({ ok: false, error: e });
          void hello("error");
        });
      }
    });
    ws.on("error", () => {});
    ws.on("close", () => {
      rooms.get(file)?.delete(c);
      selections.delete(c);
      if (rooms.get(file)?.size === 0) rooms.delete(file);
      diagramsChanged();
    });
  }

  function setRequests(file: string, list: Request[]) {
    requests.set(file, list.slice(-MAX_REQUESTS));
    persist(file);
    broadcast(file, { t: "requests", requests: requests.get(file) });
    diagramsChanged();
  }
  function addRequest(file: string, r: Request) {
    load(file);
    const finish = log.begin(file, { source: "tab", tool: "request", summary: r.text, ids: r.ids });
    finish({ ok: true });
    setRequests(file, [...(requests.get(file) ?? []), r]);
  }
  // Open requests (of one file, or of every file this daemon knows), marked taken unless peek.
  function takeRequests(file: string | null, peek: boolean) {
    const files = file ? (load(file), [file]) : [...requests.keys()];
    const out: (Request & { file: string })[] = [];
    for (const f of files) {
      const list = requests.get(f) ?? [];
      const open = list.filter((r) => r.status === "open");
      if (!open.length) continue;
      out.push(...open.map((r) => ({ ...r, file: f })));
      if (!peek) setRequests(f, list.map((r) => (r.status === "open" ? { ...r, status: "taken" as const } : r)));
    }
    return out;
  }

  function addNote(file: string, text: unknown, ids: unknown, level: unknown, request?: unknown) {
    if (typeof text !== "string" || !text.trim() || text.length > MAX_NOTE_TEXT) throw new Error(`text is required, at most ${MAX_NOTE_TEXT} characters`);
    if (ids !== undefined && (!Array.isArray(ids) || ids.length > 100 || ids.some((i) => typeof i !== "string"))) throw new Error("ids must be an array of strings");
    if (level !== undefined && level !== "info" && level !== "warning") throw new Error('level must be "info" or "warning"');
    load(file);
    if (request !== undefined && (typeof request !== "string" || !(requests.get(file) ?? []).some((r) => r.id === request))) throw new Error(`unknown request ${String(request)} for this file`);
    const note: Note = { id: randomBytes(6).toString("hex"), text, ids: (ids as string[] | undefined) ?? [], level: (level as Note["level"] | undefined) ?? "info", at: Date.now() };
    if (typeof request === "string") {
      note.request = request;
      setRequests(file, (requests.get(file) ?? []).map((r) => (r.id === request ? { ...r, status: "done" as const } : r)));
    }
    const list = [...(notes.get(file) ?? []), note].slice(-MAX_NOTES);
    notes.set(file, list);
    persist(file);
    broadcast(file, { t: "notes", notes: list });
    diagramsChanged();
    return { ok: true, id: note.id, count: list.length };
  }

  // The most recent selection among the open tabs of a file (a click in another tab replaces it).
  function selection(file: string) {
    const tabs = room(file);
    let best: { page: string | null; ids: string[]; at: number } | undefined;
    for (const c of tabs) {
      const s = selections.get(c);
      if (s && (!best || s.at >= best.at)) best = s;
    }
    return { tabs: tabs.length, page: best?.page ?? null, ids: best?.ids ?? [], at: best?.at ?? null };
  }

  function clearNotes(file: string) {
    load(file);
    notes.delete(file);
    persist(file);
    broadcast(file, { t: "notes", notes: [] });
    diagramsChanged();
    return { ok: true, count: 0 };
  }

  return {
    enabled: sync !== undefined,
    attach,
    watch,
    activity,
    afterMutation,
    scheduleSettle,
    addNote,
    clearNotes,
    takeRequests,
    selection,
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
      diagramsChanged();
      try {
        return await fn();
      } finally {
        applying.delete(file);
        broadcast(file, agentMsg(file));
        diagramsChanged();
      }
    },
    diagramsChanged,
    clients: () => [...rooms.values()].reduce((n, s) => n + s.size, 0),
    close() {
      clearInterval(timer);
      if (diagramsTimer) clearTimeout(diagramsTimer);
      store?.flush();
      for (const f of watched) unwatchFile(f);
      for (const s of rooms.values()) for (const c of s) c.ws.terminate();
    },
  };
}
