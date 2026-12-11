// Pure 2D helpers for the L1 geometry rules.
export type Pt = { x: number; y: number };
export type Box = { x: number; y: number; w: number; h: number };

// True when the intersection of a and b is wider and taller than tol (tol 0: any area, touching is not enough).
export function rectsOverlap(a: Box, b: Box, tol = 0): boolean {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > tol && h > tol;
}

export function shrinkRect(r: Box, d: number): Box {
  return { x: r.x + d, y: r.y + d, w: r.w - 2 * d, h: r.h - 2 * d };
}

function cross(o: Pt, a: Pt, b: Pt): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function inBox(p: Pt, a: Pt, b: Pt): boolean {
  return p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x) && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y);
}

// Closed segments: touching endpoints, collinear overlap and zero-length segments (points) all count.
export function segmentsIntersect(p1: Pt, p2: Pt, q1: Pt, q2: Pt): boolean {
  const d1 = cross(q1, q2, p1);
  const d2 = cross(q1, q2, p2);
  const d3 = cross(p1, p2, q1);
  const d4 = cross(p1, p2, q2);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  if (d1 === 0 && inBox(p1, q1, q2)) return true;
  if (d2 === 0 && inBox(p2, q1, q2)) return true;
  if (d3 === 0 && inBox(q1, p1, p2)) return true;
  if (d4 === 0 && inBox(q2, p1, p2)) return true;
  return false;
}

// Closed rectangle: a segment that only touches the border or lies inside counts. Rects with w or h < 0 never match.
export function segmentIntersectsRect(p: Pt, q: Pt, r: Box): boolean {
  if (r.w < 0 || r.h < 0) return false;
  const x1 = r.x + r.w;
  const y1 = r.y + r.h;
  const inside = (a: Pt) => a.x >= r.x && a.x <= x1 && a.y >= r.y && a.y <= y1;
  if (inside(p) || inside(q)) return true;
  const tl = { x: r.x, y: r.y };
  const tr = { x: x1, y: r.y };
  const br = { x: x1, y: y1 };
  const bl = { x: r.x, y: y1 };
  return segmentsIntersect(p, q, tl, tr) || segmentsIntersect(p, q, tr, br) || segmentsIntersect(p, q, br, bl) || segmentsIntersect(p, q, bl, tl);
}

export type Aabb = { x0: number; y0: number; x1: number; y1: number };

// Uniform-grid broad phase: calls cb(i, j) with i < j once for every pair of boxes whose closed AABBs intersect.
// A pair sharing several cells is reported only from the cell holding the corner of the intersection (max of mins).
//
// A box spanning more than MAX_BOX_CELLS grid cells (a huge or infinite box) is not bucketed, which would cost
// one bucket per cell (1e6 x 1e6 px is ~6e7 buckets). It is tested directly against every other box instead.
export const MAX_BOX_CELLS = 256;

export function forEachBoxPair(boxes: Aabb[], cell: number, cb: (i: number, j: number) => void): void {
  const buckets = new Map<string, { cx: number; cy: number; items: number[] }>();
  const big = new Set<number>();
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const span = (Math.floor(b.x1 / cell) - Math.floor(b.x0 / cell) + 1) * (Math.floor(b.y1 / cell) - Math.floor(b.y0 / cell) + 1);
    if (!(span <= MAX_BOX_CELLS)) {
      big.add(i);
      continue;
    }
    const cx1 = Math.floor(b.x1 / cell);
    const cy1 = Math.floor(b.y1 / cell);
    for (let cx = Math.floor(b.x0 / cell); cx <= cx1; cx++) {
      for (let cy = Math.floor(b.y0 / cell); cy <= cy1; cy++) {
        const k = cx + "," + cy;
        let bk = buckets.get(k);
        if (!bk) buckets.set(k, (bk = { cx, cy, items: [] }));
        bk.items.push(i);
      }
    }
  }
  for (const { cx, cy, items } of buckets.values()) {
    for (let a = 0; a < items.length; a++) {
      for (let b = a + 1; b < items.length; b++) {
        const i = items[a];
        const j = items[b];
        const A = boxes[i];
        const B = boxes[j];
        const mx = Math.max(A.x0, B.x0);
        const my = Math.max(A.y0, B.y0);
        if (mx > Math.min(A.x1, B.x1) || my > Math.min(A.y1, B.y1)) continue;
        if (Math.floor(mx / cell) !== cx || Math.floor(my / cell) !== cy) continue;
        cb(i, j);
      }
    }
  }
  for (const i of big) {
    const A = boxes[i];
    for (let j = 0; j < boxes.length; j++) {
      if (j === i || (big.has(j) && j < i)) continue; // a big pair is reported once, from the lower index
      const B = boxes[j];
      if (!(Math.max(A.x0, B.x0) <= Math.min(A.x1, B.x1) && Math.max(A.y0, B.y0) <= Math.min(A.y1, B.y1))) continue; // false for NaN
      if (i < j) cb(i, j);
      else cb(j, i);
    }
  }
}
