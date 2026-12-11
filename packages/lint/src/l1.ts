// L1 geometry lint: pure functions over a MeasuredScene (plan section 7, tier L1). No browser needed.
//
// Perf approach: one uniform-grid broad phase (forEachBoxPair) over vertex bounds, label boxes and edge
// segments; only pairs sharing a grid cell reach the exact tests, so cost is near linear for normal
// diagrams instead of O(n^2) over 1000 vertices and 1500 edges.
//
// Assumptions:
// - A scene is one page; all coordinates are absolute. Vertex "parent" is a vertex id or a layer id.
// - Ancestor/descendant pairs are never reported as overlapping (a container holds its children).
// - Containers are skipped by L1.label-overflow: their label sits in the header, outside the measured body.
// - A label box that does not overlap its shape at all is an outside label set by style, not an overflow.
// - L1.edge-crossings counts edge pairs, not segment pairs. Pairs sharing a terminal vertex, or two
//   segments sharing an endpoint coordinate, are not crossings.
// - Backdrops: a vertex that is not a container, is unlabeled or filled, and fully contains another vertex
//   (a background rectangle or lane drawn by hand) does not get L1.overlap with what it contains, and edges
//   that start or end inside it do not get L1.edge-through-node for it. Any other overlap stays an error, and
//   so does a labeled, unfilled box around other vertices (that should be a real container).
// - L1.label-overlap does not repeat pairs of vertices whose bounds already overlap (L1.overlap covers them).
import type { Issue, MeasuredScene } from "@diagent/spec";
import { forEachBoxPair, rectsOverlap, segmentIntersectsRect, segmentsIntersect, shrinkRect } from "./geometry.ts";
import type { Aabb, Box, Pt } from "./geometry.ts";

export type L1Options = { crossingsWarnAt?: number };

type Vertex = Extract<MeasuredScene["cells"][number], { kind: "vertex" }>;
type Edge = Extract<MeasuredScene["cells"][number], { kind: "edge" }>;

type Item =
  | { kind: "v"; v: Vertex }
  | { kind: "vl"; v: Vertex; rect: Box }
  | { kind: "el"; e: Edge; rect: Box }
  | { kind: "seg"; e: Edge; ei: number; p: Pt; q: Pt };

const OVERLAP_TOL = 1;
const NODE_TOL = 2;
const OVERFLOW_TOL = 2;
const CELL = 128;

function mk(rule: string, severity: Issue["severity"], ids: string[], message: string, hint: string, page: string): Issue {
  return { rule, severity, ids, message, hint, page };
}

function parseHex(c: string | undefined, fallback: [number, number, number]): [number, number, number] | null {
  if (c === undefined) return fallback;
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function luminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(fg: [number, number, number], bg: [number, number, number]): number {
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const contains = (outer: Box, inner: Box) =>
  inner.x >= outer.x - OVERLAP_TOL && inner.y >= outer.y - OVERLAP_TOL &&
  inner.x + inner.w <= outer.x + outer.w + OVERLAP_TOL && inner.y + inner.h <= outer.y + outer.h + OVERLAP_TOL;

const aabb = (r: Box): Aabb => ({ x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h });

export function lintScene(scene: MeasuredScene, opts: L1Options = {}): Issue[] {
  const page = scene.page;
  const crossingsWarnAt = opts.crossingsWarnAt ?? 3;
  const vertices: Vertex[] = [];
  const edges: Edge[] = [];
  for (const c of scene.cells) (c.kind === "vertex" ? vertices : edges).push(c as never);
  const byId = new Map(vertices.map((v) => [v.id, v]));

  // isAncestor(a, b): a is a strict ancestor of b (cycle-safe walk up the parent chain).
  const isAncestor = (a: string, b: string): boolean => {
    let cur = byId.get(b)?.parent;
    for (let n = 0; cur !== undefined && n < 1000; n++) {
      if (cur === a) return true;
      cur = byId.get(cur)?.parent;
    }
    return false;
  };
  const related = (a: string, b: string) => isAncestor(a, b) || isAncestor(b, a);
  // x is source/target of e, or an ancestor of either.
  const belongsToEdge = (e: Edge, x: string) =>
    [e.source, e.target].some((t) => t !== null && (t === x || isAncestor(x, t)));

  const edgeCount = edges.length;
  const connected = new Set<string>();
  for (const e of edges) {
    if (e.source) connected.add(e.source);
    if (e.target) connected.add(e.target);
  }

  const out: Record<string, Issue[]> = {};
  const push = (i: Issue) => (out[i.rule] ??= []).push(i);

  // Per-cell checks.
  for (const v of vertices) {
    const textOnly = v.shape === "text";
    if (v.labelBounds && !textOnly && !v.container) {
      const b = v.bounds;
      const l = v.labelBounds;
      const over = Math.max(b.x - l.x, b.y - l.y, l.x + l.w - (b.x + b.w), l.y + l.h - (b.y + b.h));
      // A label wholly outside its shape is placed there by style (e.g. actor, verticalLabelPosition=bottom).
      const insideW = Math.min(l.x + l.w, b.x + b.w) - Math.max(l.x, b.x);
      const insideH = Math.min(l.y + l.h, b.y + b.h) - Math.max(l.y, b.y);
      const placedOutside = insideW <= OVERFLOW_TOL || insideH <= OVERFLOW_TOL;
      if (over > OVERFLOW_TOL && !placedOutside) {
        push(mk("L1.label-overflow", "warning", [v.id], `Label of "${v.id}" extends ${over.toFixed(1)}px outside its shape`, "Enlarge the shape, shorten the label or reduce the font size", page));
      }
    }
    if (!v.container && !textOnly && edgeCount > 0 && !connected.has(v.id)) {
      push(mk("L1.isolated-node", "warning", [v.id], `Node "${v.id}" has no edges`, "Connect it to the rest of the diagram or remove it", page));
    }
    const fg = parseHex(v.fontColor, [0, 0, 0]);
    const bg = parseHex(v.fillColor, [255, 255, 255]);
    // No text, nothing to read: a dark fill without a label is not a contrast problem.
    if (fg && bg && v.label.trim() !== "") {
      const r = contrastRatio(fg, bg);
      if (r < 4.5) {
        push(mk("L1.low-contrast", "warning", [v.id], `Text contrast of "${v.id}" is ${r.toFixed(2)}:1, below 4.5:1`, "Use a darker font color or a lighter fill color", page));
      }
    }
    if (v.fontSize !== undefined && v.fontSize < 9) {
      push(mk("L1.small-font", "warning", [v.id], `Font size ${v.fontSize} of "${v.id}" is below 9`, "Use a font size of at least 9", page));
    }
  }
  for (const e of edges) {
    if (e.fontSize !== undefined && e.fontSize < 9 && e.label !== "") {
      push(mk("L1.small-font", "warning", [e.id], `Font size ${e.fontSize} of edge "${e.id}" is below 9`, "Use a font size of at least 9", page));
    }
  }

  // Pairwise checks through one broad phase.
  const items: Item[] = [];
  const boxes: Aabb[] = [];
  const add = (it: Item, b: Aabb) => {
    items.push(it);
    boxes.push(b);
  };
  const visible = (v: Vertex) => !(v.shape === "text" && v.label.trim() === "");
  for (const v of vertices) {
    if (!visible(v)) continue;
    add({ kind: "v", v }, aabb(v.bounds));
    if (v.labelBounds) add({ kind: "vl", v, rect: v.labelBounds }, aabb(v.labelBounds));
  }
  edges.forEach((e, ei) => {
    if (e.labelBounds) add({ kind: "el", e, rect: e.labelBounds }, aabb(e.labelBounds));
    for (let k = 0; k + 1 < e.points.length; k++) {
      const p = e.points[k];
      const q = e.points[k + 1];
      add({ kind: "seg", e, ei, p, q }, { x0: Math.min(p.x, q.x), y0: Math.min(p.y, q.y), x1: Math.max(p.x, q.x), y1: Math.max(p.y, q.y) });
    }
  });

  const crossPairs = new Set<string>();
  const crossIds = new Set<string>();
  const seen = new Set<string>();
  const once = (rule: string, a: string, b: string) => {
    const k = rule + "|" + a + "|" + b;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  };

  const isBackdrop = (v: Vertex) => !v.container && (v.label.trim() === "" || v.fillColor !== undefined);
  const holds = (a: Vertex, b: Vertex) => isBackdrop(a) && contains(a.bounds, b.bounds);
  const boundsOverlap = (a: Vertex, b: Vertex) => !related(a.id, b.id) && rectsOverlap(a.bounds, b.bounds, OVERLAP_TOL);
  const overlapV = (a: Vertex, b: Vertex) => boundsOverlap(a, b) && !holds(a, b) && !holds(b, a);
  // Pairs L1.overlap covers or deliberately allows: their labels are not checked against each other.
  const settled = (a: Vertex, b: Vertex) => boundsOverlap(a, b) || holds(a, b) || holds(b, a);

  const labelPair = (ownerA: string, ra: Box, ownerB: string, rb: Box, what: string) => {
    if (rectsOverlap(ra, rb, OVERLAP_TOL) && once("L1.label-overlap", ownerA, ownerB + what)) {
      push(mk("L1.label-overlap", "warning", [ownerA, ownerB], `Label of "${ownerA}" overlaps ${what} "${ownerB}"`, "Move the label or the other element apart, or shorten the label", page));
    }
  };

  forEachBoxPair(boxes, CELL, (i, j) => {
    let a = items[i];
    let b = items[j];
    if (a.kind > b.kind) [a, b] = [b, a]; // string order of kinds: el, seg, v, vl
    const kinds = a.kind + "+" + b.kind;
    switch (kinds) {
      case "v+v": {
        const x = (a as { v: Vertex }).v;
        const y = (b as { v: Vertex }).v;
        if (overlapV(x, y)) {
          push(mk("L1.overlap", "error", [x.id, y.id], `"${x.id}" and "${y.id}" overlap`, "Move one of them or resize so the bounds do not intersect", page));
        }
        break;
      }
      case "seg+v": {
        const s = a as Extract<Item, { kind: "seg" }>;
        const v = (b as { v: Vertex }).v;
        if (belongsToEdge(s.e, v.id)) break;
        if ([s.e.source, s.e.target].some((t) => { const tv = t === null ? undefined : byId.get(t); return tv !== undefined && tv !== v && holds(v, tv); })) break;
        const inner = shrinkRect(v.bounds, NODE_TOL);
        if (inner.w > 0 && inner.h > 0 && segmentIntersectsRect(s.p, s.q, inner) && once("L1.edge-through-node", s.e.id, v.id)) {
          push(mk("L1.edge-through-node", "error", [s.e.id, v.id], `Edge "${s.e.id}" passes through node "${v.id}"`, "Add waypoints to route the edge around the node or move the node", page));
        }
        break;
      }
      case "seg+seg": {
        const s = a as Extract<Item, { kind: "seg" }>;
        const t = b as Extract<Item, { kind: "seg" }>;
        if (s.ei === t.ei) break;
        const key = s.ei < t.ei ? s.ei + "|" + t.ei : t.ei + "|" + s.ei;
        if (crossPairs.has(key)) break;
        const shareTerminal = [s.e.source, s.e.target].some((x) => x !== null && (x === t.e.source || x === t.e.target));
        if (shareTerminal) break;
        const sharePoint = [s.p, s.q].some((u) => [t.p, t.q].some((w) => u.x === w.x && u.y === w.y));
        if (sharePoint) break;
        if (segmentsIntersect(s.p, s.q, t.p, t.q)) {
          crossPairs.add(key);
          crossIds.add(s.e.id);
          crossIds.add(t.e.id);
        }
        break;
      }
      case "el+el": {
        const x = a as Extract<Item, { kind: "el" }>;
        const y = b as Extract<Item, { kind: "el" }>;
        labelPair(x.e.id, x.rect, y.e.id, y.rect, "label of");
        break;
      }
      case "v+vl": {
        const v = (a as { v: Vertex }).v;
        const l = b as Extract<Item, { kind: "vl" }>;
        if (v.id === l.v.id || related(v.id, l.v.id) || settled(v, l.v)) break;
        labelPair(l.v.id, l.rect, v.id, v.bounds, "node");
        break;
      }
      case "el+v": {
        const l = a as Extract<Item, { kind: "el" }>;
        const v = (b as { v: Vertex }).v;
        if (belongsToEdge(l.e, v.id)) break;
        labelPair(l.e.id, l.rect, v.id, v.bounds, "node");
        break;
      }
      case "vl+vl": {
        const x = a as Extract<Item, { kind: "vl" }>;
        const y = b as Extract<Item, { kind: "vl" }>;
        if (related(x.v.id, y.v.id) || settled(x.v, y.v)) break;
        labelPair(x.v.id, x.rect, y.v.id, y.rect, "label of");
        break;
      }
      case "el+vl": {
        const x = a as Extract<Item, { kind: "el" }>;
        const y = b as Extract<Item, { kind: "vl" }>;
        labelPair(x.e.id, x.rect, y.v.id, y.rect, "label of");
        break;
      }
    }
  });

  if (crossPairs.size > crossingsWarnAt) {
    const ids = edges.map((e) => e.id).filter((id) => crossIds.has(id));
    push(mk("L1.edge-crossings", "warning", ids, `${crossPairs.size} edge crossings (more than ${crossingsWarnAt})`, "Reorder nodes or change edge routing to reduce crossings", page));
  }

  const order = ["L1.overlap", "L1.edge-through-node", "L1.label-overflow", "L1.label-overlap", "L1.edge-crossings", "L1.isolated-node", "L1.low-contrast", "L1.small-font"];
  const issues: Issue[] = [];
  for (const r of order) {
    const list = out[r] ?? [];
    const key = new Map(list.map((i) => [i, i.ids.join("|")]));
    list.sort((p, q) => (key.get(p)! < key.get(q)! ? -1 : key.get(p)! > key.get(q)! ? 1 : 0));
    issues.push(...list);
  }
  return issues;
}
