import { randomBytes } from "node:crypto";

// Activity log: what MCP clients and tabs did to a file. In memory, one ring per canonical file.
// An entry holds metadata only: never XML, file contents, tokens, one-time URLs or image data.
export type Activity = {
  id: string;
  at: number; // start, ms since epoch
  source: "mcp" | "tab";
  client: string; // MCP clientInfo.name ("mcp" when unknown), "tab" for tab edits
  session?: string;
  tool: string;
  pending: boolean;
  ms: number | null; // duration, null while pending
  ok: boolean | null; // null while pending
  error?: string;
  summary: string;
  ids: string[]; // touched cell ids
  changes?: Changes; // the same ids by what happened to them; the tab looks up the names
};
export type Changes = { added: string[]; updated: string[]; removed: string[] };

export const MAX_ENTRIES = 200;
export const MAX_IDS = 500;
const MAX_SUMMARY = 120;
const MAX_ERROR = 300;
const MAX_NAME = 64;

const cut = (s: unknown, n: number) => {
  const t = typeof s === "string" ? s : String(s ?? "");
  return t.length > n ? t.slice(0, n - 3) + "..." : t;
};
const cleanIds = (ids: unknown): string[] =>
  Array.isArray(ids) ? [...new Set(ids.filter((i): i is string => typeof i === "string" && i.length > 0 && i.length <= 200))].slice(0, MAX_IDS) : [];

const cleanChanges = (c: any): { changes?: Changes } => {
  const changes = { added: cleanIds(c?.added), updated: cleanIds(c?.updated), removed: cleanIds(c?.removed) };
  return changes.added.length + changes.updated.length + changes.removed.length ? { changes } : {};
};

export type Begin = { source: Activity["source"]; client?: unknown; session?: unknown; tool: string; summary?: string; ids?: unknown; changes?: unknown };
export type Finish = { ok: boolean; error?: unknown; summary?: string; ids?: unknown };

export function createActivity(broadcast: (file: string, msg: object) => void, onFinish: (file: string) => void = () => {}) {
  const done = new Map<string, Activity[]>(); // finished entries, oldest first
  const open = new Map<string, Map<string, Activity>>(); // in flight

  function begin(file: string, b: Begin): (r: Finish) => void {
    const e: Activity = {
      id: randomBytes(6).toString("hex"),
      at: Date.now(),
      source: b.source,
      client: cut(typeof b.client === "string" && b.client.trim() ? b.client.trim() : b.source === "tab" ? "tab" : "mcp", MAX_NAME),
      tool: cut(b.tool, MAX_NAME),
      pending: true,
      ms: null,
      ok: null,
      summary: cut(b.summary ?? "", MAX_SUMMARY),
      ids: cleanIds(b.ids),
      ...cleanChanges(b.changes),
    };
    if (typeof b.session === "string" && b.session) e.session = cut(b.session, MAX_NAME);
    if (!open.has(file)) open.set(file, new Map());
    open.get(file)!.set(e.id, e);
    broadcast(file, { t: "activity", entry: { ...e } });
    let finished = false;
    return (r) => {
      if (finished) return;
      finished = true;
      open.get(file)?.delete(e.id);
      if (open.get(file)?.size === 0) open.delete(file);
      e.pending = false;
      e.ms = Date.now() - e.at;
      e.ok = r.ok;
      if (!r.ok) e.error = cut((r.error as any)?.message ?? r.error ?? "failed", MAX_ERROR);
      if (r.summary !== undefined) e.summary = cut(r.summary, MAX_SUMMARY);
      if (r.ids !== undefined) e.ids = cleanIds(r.ids);
      const list = done.get(file) ?? [];
      list.push(e);
      if (list.length > MAX_ENTRIES) list.splice(0, list.length - MAX_ENTRIES);
      done.set(file, list);
      broadcast(file, { t: "activity", entry: { ...e } });
      onFinish(file);
    };
  }

  // Backlog for a tab's first sync: finished entries then the ones still in flight, oldest first.
  const backlog = (file: string): Activity[] => [...(done.get(file) ?? []), ...(open.get(file)?.values() ?? [])].map((e) => ({ ...e }));

  // Finished entries of a file, for persistence.
  const finished = (file: string): Activity[] => (done.get(file) ?? []).map((e) => ({ ...e }));

  // Puts saved entries back after a restart, before any new one. Anything not shaped like an entry is dropped.
  function hydrate(file: string, entries: unknown) {
    if (!Array.isArray(entries) || done.has(file)) return;
    const ok = entries.filter((e): e is Activity => !!e && typeof e === "object" && typeof e.id === "string" && typeof e.tool === "string" && typeof e.at === "number");
    const list = ok.slice(-MAX_ENTRIES).map((e) => ({
      id: cut(e.id, 32), at: e.at, source: e.source === "tab" ? "tab" as const : "mcp" as const, client: cut(e.client, MAX_NAME), tool: cut(e.tool, MAX_NAME),
      pending: false, ms: typeof e.ms === "number" ? e.ms : null, ok: typeof e.ok === "boolean" ? e.ok : null, summary: cut(e.summary ?? "", MAX_SUMMARY), ids: cleanIds(e.ids),
      ...cleanChanges(e.changes), ...(typeof e.error === "string" ? { error: cut(e.error, MAX_ERROR) } : {}), ...(typeof e.session === "string" ? { session: cut(e.session, MAX_NAME) } : {}),
    }));
    if (list.length) done.set(file, list);
  }

  return { begin, backlog, finished, hydrate };
}

// "addNode 5, update 3, layout verticalflow": counts per op kind, layout ops by algorithm. Reads raw params, never throws.
export function patchSummary(params: any): { summary: string; ids: string[]; changes: Changes } {
  const ops: any[] = Array.isArray(params?.ops) ? params.ops : [];
  const counts = new Map<string, number>();
  const ids: string[] = [];
  const changes: Changes = { added: [], updated: [], removed: [] };
  for (const op of ops) {
    const kind = typeof op?.op === "string" ? op.op.replace(/[^A-Za-z]/g, "").slice(0, 20) || "?" : "?";
    if (kind === "layout") {
      const alg = typeof op.algorithm === "string" ? op.algorithm.replace(/[^A-Za-z]/g, "").slice(0, 20) : "verticalflow";
      counts.set(`layout ${alg || "verticalflow"}`, 1);
    } else counts.set(kind, (counts.get(kind) ?? 0) + 1);
    for (const v of [op?.id, ...(Array.isArray(op?.children) ? op.children : []), ...(Array.isArray(op?.scope) ? op.scope : [])]) {
      if (typeof v === "string") ids.push(v);
    }
    const to = kind === "addNode" || kind === "addEdge" || kind === "group" ? changes.added : kind === "update" ? changes.updated : kind === "remove" ? changes.removed : null;
    if (to && typeof op.id === "string") to.push(op.id);
  }
  const summary = [...counts].map(([k, n]) => (k.startsWith("layout ") ? k : `${k} ${n}`)).join(", ");
  return { summary, ids: cleanIds(ids), changes };
}

// Counts and ids of a drawio pages diff ({i: pages, r: page ids, u: {pageId: {cells: {i: [cell], r: [ids], u: {id: ...}}}}}).
export function diffSummary(diff: any): { summary: string; ids: string[]; changes: Changes } {
  const changes: Changes = { added: [], updated: [], removed: [] };
  let ins = 0;
  let rem = 0;
  let upd = 0;
  const pages = diff && typeof diff === "object" && diff.u && typeof diff.u === "object" ? Object.values(diff.u) : [];
  for (const p of pages as any[]) {
    const c = p?.cells;
    if (!c || typeof c !== "object") continue;
    if (Array.isArray(c.i)) for (const cell of c.i) (ins++, typeof cell?.id === "string" && changes.added.push(cell.id));
    if (Array.isArray(c.r)) for (const id of c.r) (rem++, typeof id === "string" && changes.removed.push(id));
    if (c.u && typeof c.u === "object") for (const id of Object.keys(c.u)) (upd++, changes.updated.push(id));
  }
  const parts = [ins && `add ${ins}`, upd && `update ${upd}`, rem && `remove ${rem}`].filter(Boolean);
  return { summary: parts.join(", ") || "page change", ids: cleanIds([...changes.added, ...changes.removed, ...changes.updated]), changes };
}
