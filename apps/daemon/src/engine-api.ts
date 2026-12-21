import type { DiagramSpec, PagesPatch, PagesResult, Patch, PatchResult } from "@pairdraw/spec";

export interface PatchHooks {
  // Called once the ops are applied, before save, so tabs can be updated early.
  afterApply?: () => Promise<void> | void;
}

export interface DiffResult {
  diff: unknown; // drawio pages diff, null when nothing changed
  hash: string; // drawio getHashValueForPages after the change
  reloaded: boolean; // the page was reloaded from disk meanwhile: send a full resync instead of the diff
  error?: string | null;
}

// Tab sync support. Optional on EngineApi: FakeEngine has none.
export interface EngineSync {
  snapshot(file: string): Promise<{ xml: string; hash: string }>;
  takeDiff(file: string): Promise<DiffResult>;
  applyDiff(file: string, diff: unknown): Promise<DiffResult>;
  reloadIfChanged(file: string): Promise<boolean | "merged">; // "merged": unsaved changes kept, needs a save; throws when the new content is not a drawio file
  save(file: string): Promise<void>;
  replace(file: string, xml: string): Promise<void>; // whole new content (restore): engine, then disk; next takeDiff reports reloaded
}

// One shape of drawio's libraries: pass style and the size to addNode as they are.
export type ShapeHit = { title: string; style: Record<string, string>; w: number; h: number };

export interface EngineApi {
  applyPatch(p: Patch, hooks?: PatchHooks): Promise<PatchResult>;
  applyPageOps(p: PagesPatch, hooks?: PatchHooks): Promise<PagesResult>; // add, rename, remove, duplicate, move pages
  getSpec(file: string): Promise<DiagramSpec>;
  screenshot(file: string, opts?: { page?: string; labels?: boolean }): Promise<Buffer>; // labels: draw each cell id on the image
  export(file: string, opts: { format: "svg" | "png" | "pdf"; page?: string; scale?: number }): Promise<Buffer>;
  searchShapes(query: string, limit: number): Promise<ShapeHit[]>;
  diffXml?(a: string, b: string): Promise<{ pages: unknown[]; summary: string }>; // semantic diff of two file texts
  sync?: EngineSync;
  close?(): Promise<void>; // releases the browser; the daemon calls it on shutdown
}

// 1x1 transparent PNG.
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

type FakeNode = { id: string; label: string; shape: string; parent?: string };
type FakeEdge = { id: string; source: string; target: string; label?: string };
type FakeDoc = { nodes: Map<string, FakeNode>; edges: Map<string, FakeEdge> };

// In-memory engine for transport tests. Deterministic.
export class FakeEngine implements EngineApi {
  private docs = new Map<string, FakeDoc>();
  private opts: { delayMs?: number };
  constructor(opts: { delayMs?: number } = {}) {
    this.opts = opts;
  }

  private doc(file: string): FakeDoc {
    let d = this.docs.get(file);
    if (!d) this.docs.set(file, (d = { nodes: new Map(), edges: new Map() }));
    return d;
  }

  async applyPatch(p: Patch): Promise<PatchResult> {
    if (this.opts.delayMs) await new Promise((r) => setTimeout(r, this.opts.delayMs));
    const d = this.doc(p.file);
    for (const op of p.ops) {
      if (op.op === "addNode") d.nodes.set(op.id, { id: op.id, label: op.label, shape: op.shape, parent: op.parent });
      else if (op.op === "addEdge") d.edges.set(op.id, { id: op.id, source: op.source, target: op.target, label: op.label });
      else if (op.op === "update") {
        const n = d.nodes.get(op.id);
        if (n && op.label !== undefined) n.label = op.label;
      } else if (op.op === "remove") {
        d.nodes.delete(op.id);
        d.edges.delete(op.id);
        for (const [eid, e] of d.edges) if (e.source === op.id || e.target === op.id) d.edges.delete(eid);
      }
    }
    return { ok: true, applied: p.ops.length, issues: [] };
  }

  async applyPageOps(_p: PagesPatch): Promise<PagesResult> {
    return { ok: false, applied: 0, pages: [{ id: "page-1", name: "Page-1" }], error: "FakeEngine has one page" };
  }

  async getSpec(file: string): Promise<DiagramSpec> {
    const d = this.doc(file);
    return {
      file,
      pages: [{ id: "page-1", name: "Page-1", nodes: [...d.nodes.values()], edges: [...d.edges.values()] }],
    };
  }

  async screenshot(_file: string): Promise<Buffer> {
    return PNG_1X1;
  }

  async searchShapes(query: string, limit: number): Promise<ShapeHit[]> {
    const all: ShapeHit[] = [{ title: "Lambda", style: { shape: "mxgraph.aws4.resourceIcon", resIcon: "mxgraph.aws4.lambda" }, w: 78, h: 78 }];
    return all.filter((s) => s.title.toLowerCase().includes(query.toLowerCase())).slice(0, limit);
  }

  async export(_file: string, opts: { format: "svg" | "png" | "pdf" }): Promise<Buffer> {
    if (opts.format === "png") return PNG_1X1;
    return Buffer.from(opts.format === "svg" ? '<svg xmlns="http://www.w3.org/2000/svg"/>' : "%PDF-1.4\n%%EOF\n");
  }
}
