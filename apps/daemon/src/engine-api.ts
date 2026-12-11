import type { DiagramSpec, Issue, Patch, PatchResult } from "@diagent/spec";

export interface PatchHooks {
  // Called once the ops are applied, before lint and save, so tabs can be updated early.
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
  reloadIfChanged(file: string): Promise<boolean>; // throws when the new content is not a drawio file
  save(file: string): Promise<void>;
}

export interface EngineApi {
  applyPatch(p: Patch, hooks?: PatchHooks): Promise<PatchResult>;
  getSpec(file: string): Promise<DiagramSpec>;
  lint(file: string): Promise<Issue[]>;
  screenshot(file: string): Promise<Buffer>;
  sync?: EngineSync;
}

// 1x1 transparent PNG.
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

type FakeNode = { id: string; label: string; shape: string; parent?: string };
type FakeEdge = { id: string; source: string; target: string; label?: string };
type FakeDoc = { nodes: Map<string, FakeNode>; edges: Map<string, FakeEdge> };

// In-memory engine for transport tests. Deterministic; dangling edges are reported at the end of a patch.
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
    return { ok: true, applied: p.ops.length, issues: await this.lint(p.file) };
  }

  async getSpec(file: string): Promise<DiagramSpec> {
    const d = this.doc(file);
    return {
      file,
      pages: [{ id: "page-1", name: "Page-1", nodes: [...d.nodes.values()], edges: [...d.edges.values()] }],
    };
  }

  async lint(file: string): Promise<Issue[]> {
    const d = this.doc(file);
    const issues: Issue[] = [];
    for (const e of d.edges.values()) {
      for (const end of [e.source, e.target]) {
        if (!d.nodes.has(end)) {
          issues.push({
            rule: "L0.dangling-edge",
            severity: "error",
            ids: [e.id, end],
            message: `edge ${e.id} references missing id ${end}`,
            hint: `add node ${end} or remove edge ${e.id}`,
          });
        }
      }
    }
    return issues;
  }

  async screenshot(_file: string): Promise<Buffer> {
    return PNG_1X1;
  }
}
