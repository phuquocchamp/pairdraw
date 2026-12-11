// Light lint mode (plan section 2): pure Node, L0 structural rules only.
import { readFile } from "node:fs/promises";
import { inflateRawSync } from "node:zlib";
import { DOMParser } from "@xmldom/xmldom";
import type { Issue } from "@diagent/spec";

export type { Issue };

type El = {
  nodeName: string;
  nodeType: number;
  childNodes: ArrayLike<El>;
  textContent: string | null;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
};

export type LintOptions = Record<string, never>;

type Cell = { id: string; parent: string | null; source: string | null; target: string | null; vertex: boolean; edge: boolean; hasGeometry: boolean; hasTerminalPoint: boolean };

const WRAPPERS = new Set(["object", "UserObject", "XMLNode"]);

function children(el: El, name?: string): El[] {
  const out: El[] = [];
  for (let i = 0; i < el.childNodes.length; i++) {
    const c = el.childNodes[i];
    if (c.nodeType === 1 && (!name || c.nodeName === name)) out.push(c);
  }
  return out;
}

function issue(rule: string, severity: Issue["severity"], ids: string[], message: string, hint: string, page?: string): Issue {
  const i: Issue = { rule, severity, ids, message, hint };
  if (page !== undefined) i.page = page;
  return i;
}

function parseXml(xml: string): { doc: El | null; error: string | null } {
  let error: string | null = null;
  const parser = new DOMParser({
    onError: (level, msg) => {
      if (level !== "warning" && !error) error = String(msg).split("\n")[0];
    },
  });
  try {
    const doc = parser.parseFromString(xml, "text/xml") as unknown as { documentElement: El | null };
    if (!doc.documentElement && !error) error = "no root element";
    return { doc: doc.documentElement, error };
  } catch (e) {
    return { doc: null, error: e instanceof Error ? e.message : String(e) };
  }
}

// drawio compressed diagram: base64 -> raw deflate -> URI-encoded XML.
// The output is capped: a few KB of deflate can expand to gigabytes (zip bomb).
export const MAX_INFLATED_BYTES = 50 * 1024 * 1024;

function decompress(text: string): string {
  let bytes: Buffer;
  try {
    bytes = inflateRawSync(Buffer.from(text.trim(), "base64"), { maxOutputLength: MAX_INFLATED_BYTES });
  } catch (e) {
    if ((e as { code?: string }).code === "ERR_BUFFER_TOO_LARGE") throw new Error(`decompressed page is larger than ${MAX_INFLATED_BYTES / 1024 / 1024} MB`);
    throw e;
  }
  return decodeURIComponent(bytes.toString("utf8"));
}

function readCells(root: El): Cell[] {
  const cells: Cell[] = [];
  for (const el of children(root)) {
    const wrapped = WRAPPERS.has(el.nodeName);
    const inner = wrapped ? children(el, "mxCell")[0] ?? el : el;
    if (!wrapped && el.nodeName !== "mxCell") continue;
    const geo = children(inner, "mxGeometry")[0];
    const attr = (n: string) => inner.getAttribute(n) ?? (wrapped ? el.getAttribute(n) : null);
    const hasTerminalPoint = !!geo && children(geo, "mxPoint").some((p) => {
      const as = p.getAttribute("as");
      return as === "sourcePoint" || as === "targetPoint";
    });
    cells.push({
      id: el.getAttribute("id") ?? "",
      parent: attr("parent"),
      source: attr("source"),
      target: attr("target"),
      vertex: attr("vertex") === "1",
      edge: attr("edge") === "1",
      hasGeometry: !!geo,
      hasTerminalPoint,
    });
  }
  return cells;
}

function lintModel(model: El, page: string | undefined): Issue[] {
  const out: Issue[] = [];
  const root = children(model, "root")[0];
  const cells = root ? readCells(root) : [];
  const byId = new Map<string, Cell>();
  const dups = new Map<string, number>();
  for (const c of cells) {
    if (byId.has(c.id)) dups.set(c.id, (dups.get(c.id) ?? 1) + 1);
    else byId.set(c.id, c);
  }

  const c0 = byId.get("0");
  const c1 = byId.get("1");
  const rootProblems: string[] = [];
  if (!c0) rootProblems.push('cell "0" (root) is missing');
  if (!c1) rootProblems.push('cell "1" (default layer) is missing');
  else if (c1.parent !== "0") rootProblems.push('cell "1" must have parent "0"');
  if (rootProblems.length) {
    out.push(issue("L0.missing-root-cells", "error", ["0", "1"], `Invalid root cells: ${rootProblems.join("; ")}.`, 'Start the model with <mxCell id="0"/><mxCell id="1" parent="0"/>.', page));
  }

  for (const [id, n] of dups) {
    out.push(issue("L0.duplicate-id", "error", [id], `Id "${id}" is used by ${n} cells.`, "Give every cell a unique id within the page.", page));
  }

  for (const c of cells) {
    if (c.id === "0" || c.id === "") continue;
    if (c.parent === null || c.parent === "") {
      out.push(issue("L0.missing-parent", "error", [c.id], `Cell "${c.id}" has no parent.`, 'Set parent to a layer or container id, usually "1".', page));
    } else if (!byId.has(c.parent) && !(c.parent === "0" && !c0)) {
      out.push(issue("L0.unknown-parent", "error", [c.id], `Cell "${c.id}" has parent "${c.parent}" which does not exist.`, "Point parent at an existing cell id or add the missing container.", page));
    }
  }

  for (const c of cells) {
    if (c.edge) {
      const dangling = [c.source, c.target].filter((r): r is string => !!r && !byId.has(r));
      if (dangling.length) {
        out.push(issue("L0.dangling-edge", "error", [c.id, ...dangling], `Edge "${c.id}" references non-existent cell(s): ${dangling.join(", ")}.`, "Fix source/target to existing ids or remove the edge.", page));
      }
      if (!c.source && !c.target && !c.hasTerminalPoint) {
        out.push(issue("L0.edge-unconnected", "warning", [c.id], `Edge "${c.id}" has no source, target or terminal points.`, "Connect it to cells or give it source/target points.", page));
      }
      for (const r of [c.source, c.target]) {
        if (r && byId.get(r)?.edge) {
          out.push(issue("L0.edge-to-edge", "warning", [c.id, r], `Edge "${c.id}" connects to another edge "${r}".`, "Connect to a vertex, or attach to a waypoint cell instead.", page));
        }
      }
    } else if (c.vertex && !c.hasGeometry) {
      out.push(issue("L0.vertex-no-geometry", "warning", [c.id], `Vertex "${c.id}" has no mxGeometry.`, 'Add <mxGeometry as="geometry" .../> with x, y, width and height.', page));
    }
  }

  // 0 = unvisited, 1 = on current path, 2 = done. Parent chains are functional graphs.
  const state = new Map<string, number>();
  for (const start of byId.keys()) {
    const path: string[] = [];
    let cur: string | null = start;
    while (cur !== null && byId.has(cur) && !state.get(cur)) {
      state.set(cur, 1);
      path.push(cur);
      cur = byId.get(cur)!.parent;
    }
    if (cur !== null && state.get(cur) === 1) {
      const cycle = path.slice(path.indexOf(cur));
      out.push(issue("L0.parent-cycle", "error", cycle, `Parent chain forms a cycle: ${[...cycle, cur].join(" -> ")}.`, "Break the cycle by re-parenting one of the cells.", page));
    }
    for (const id of path) state.set(id, 2);
  }
  return out;
}

export function lintXml(xml: string, _opts?: LintOptions): Issue[] {
  const { doc, error } = parseXml(xml);
  const invalid = (msg: string, page?: string) => issue("L0.invalid-xml", "error", [], msg, "Fix the XML syntax so the file parses.", page);
  if (!doc) return [invalid(`Invalid XML: ${error}`)];
  if (error) return [invalid(`Invalid XML: ${error}`)];

  if (doc.nodeName === "mxGraphModel") return lintModel(doc, undefined);
  if (doc.nodeName !== "mxfile") return [invalid(`Unexpected root element <${doc.nodeName}>, expected <mxfile> or <mxGraphModel>.`)];

  const out: Issue[] = [];
  const diagrams = children(doc, "diagram");
  if (!diagrams.length) out.push(invalid("<mxfile> has no <diagram> page."));
  for (const d of diagrams) {
    const page = d.getAttribute("name") || d.getAttribute("id") || undefined;
    let model = children(d, "mxGraphModel")[0];
    if (!model) {
      const text = (d.textContent ?? "").trim();
      if (!text) {
        out.push(invalid("Diagram page is empty.", page));
        continue;
      }
      try {
        const inner = parseXml(decompress(text));
        if (!inner.doc || inner.error) throw new Error(inner.error ?? "no root element");
        model = inner.doc;
      } catch (e) {
        out.push(invalid(`Cannot decode compressed diagram: ${e instanceof Error ? e.message : String(e)}`, page));
        continue;
      }
    }
    out.push(...lintModel(model, page));
  }
  return out;
}

export async function lintFile(path: string): Promise<Issue[]> {
  return lintXml(await readFile(path, "utf8"));
}
export { lintScene } from "./l1.ts";
export type { L1Options } from "./l1.ts";
