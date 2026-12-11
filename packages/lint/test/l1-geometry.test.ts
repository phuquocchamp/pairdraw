import { describe, it, expect } from "vitest";
import { MAX_BOX_CELLS, forEachBoxPair, rectsOverlap, segmentIntersectsRect, segmentsIntersect, shrinkRect } from "../src/geometry.ts";

const P = (x: number, y: number) => ({ x, y });
const seg = (a: number[], b: number[], c: number[], d: number[]) => segmentsIntersect(P(a[0], a[1]), P(b[0], b[1]), P(c[0], c[1]), P(d[0], d[1]));

describe("segmentsIntersect", () => {
  it("crossing X", () => expect(seg([0, 0], [10, 10], [0, 10], [10, 0])).toBe(true));
  it("disjoint", () => expect(seg([0, 0], [1, 1], [5, 5], [6, 7])).toBe(false));
  it("parallel", () => expect(seg([0, 0], [10, 0], [0, 1], [10, 1])).toBe(false));
  it("touching at an endpoint", () => expect(seg([0, 0], [5, 5], [5, 5], [10, 0])).toBe(true));
  it("T touch (endpoint on the other interior)", () => expect(seg([0, 5], [10, 5], [5, 5], [5, 20])).toBe(true));
  it("collinear overlapping", () => expect(seg([0, 0], [10, 0], [5, 0], [15, 0])).toBe(true));
  it("collinear touching at one point", () => expect(seg([0, 0], [5, 0], [5, 0], [9, 0])).toBe(true));
  it("collinear disjoint", () => expect(seg([0, 0], [4, 0], [5, 0], [9, 0])).toBe(false));
  it("collinear diagonal disjoint", () => expect(seg([0, 0], [1, 1], [2, 2], [3, 3])).toBe(false));
  it("zero length on a segment", () => expect(seg([5, 5], [5, 5], [0, 0], [10, 10])).toBe(true));
  it("zero length off a segment", () => expect(seg([5, 6], [5, 6], [0, 0], [10, 10])).toBe(false));
  it("two equal points", () => expect(seg([1, 1], [1, 1], [1, 1], [1, 1])).toBe(true));
  it("two different points", () => expect(seg([1, 1], [1, 1], [2, 2], [2, 2])).toBe(false));
  it("near miss", () => expect(seg([0, 0], [10, 0], [11, -5], [11, 5])).toBe(false));
});

describe("segmentIntersectsRect", () => {
  const r = { x: 10, y: 10, w: 20, h: 20 };
  it("passes through", () => expect(segmentIntersectsRect(P(0, 20), P(40, 20), r)).toBe(true));
  it("fully inside", () => expect(segmentIntersectsRect(P(15, 15), P(25, 25), r)).toBe(true));
  it("one end inside", () => expect(segmentIntersectsRect(P(0, 0), P(15, 15), r)).toBe(true));
  it("fully outside", () => expect(segmentIntersectsRect(P(0, 0), P(5, 40), r)).toBe(false));
  it("passes by the corner diagonally without touching", () => expect(segmentIntersectsRect(P(0, 15), P(15, 0), r)).toBe(false));
  it("touches a border from outside", () => expect(segmentIntersectsRect(P(0, 10), P(40, 10), r)).toBe(true));
  it("touches a corner only", () => expect(segmentIntersectsRect(P(0, 20), P(20, 0), r)).toBe(true));
  it("stops just short", () => expect(segmentIntersectsRect(P(0, 20), P(9.99, 20), r)).toBe(false));
  it("zero length inside", () => expect(segmentIntersectsRect(P(20, 20), P(20, 20), r)).toBe(true));
  it("zero length outside", () => expect(segmentIntersectsRect(P(5, 5), P(5, 5), r)).toBe(false));
  it("segment along an edge, collinear", () => expect(segmentIntersectsRect(P(0, 30), P(10, 30), r)).toBe(true));
  it("negative size never matches", () => expect(segmentIntersectsRect(P(0, 0), P(50, 50), { x: 10, y: 10, w: -1, h: 5 })).toBe(false));
});

describe("rectsOverlap / shrinkRect", () => {
  const a = { x: 0, y: 0, w: 10, h: 10 };
  it("overlap", () => expect(rectsOverlap(a, { x: 5, y: 5, w: 10, h: 10 })).toBe(true));
  it("touching edges is not overlap", () => expect(rectsOverlap(a, { x: 10, y: 0, w: 10, h: 10 })).toBe(false));
  it("corner touch is not overlap", () => expect(rectsOverlap(a, { x: 10, y: 10, w: 5, h: 5 })).toBe(false));
  it("tolerance: 1px sliver ignored, 2px kept", () => {
    expect(rectsOverlap(a, { x: 9, y: 0, w: 10, h: 10 }, 1)).toBe(false);
    expect(rectsOverlap(a, { x: 8, y: 0, w: 10, h: 10 }, 1)).toBe(true);
  });
  it("shrink", () => expect(shrinkRect(a, 2)).toEqual({ x: 2, y: 2, w: 6, h: 6 }));
});

describe("forEachBoxPair", () => {
  it("reports each intersecting pair exactly once, including multi-cell boxes", () => {
    const boxes = [
      { x0: 0, y0: 0, x1: 500, y1: 500 },
      { x0: 100, y0: 100, x1: 300, y1: 300 },
      { x0: 450, y0: 450, x1: 460, y1: 460 },
      { x0: 600, y0: 600, x1: 610, y1: 610 },
    ];
    const got: string[] = [];
    forEachBoxPair(boxes, 64, (i, j) => got.push(i + "-" + j));
    expect(got.sort()).toEqual(["0-1", "0-2"]);
  });
  it("matches brute force on random boxes", () => {
    let s = 7;
    const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
    const boxes = Array.from({ length: 200 }, () => {
      const x0 = rnd() * 1000 - 200;
      const y0 = rnd() * 1000 - 200;
      return { x0, y0, x1: x0 + rnd() * 150, y1: y0 + rnd() * 150 };
    });
    const exp = new Set<string>();
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1) exp.add(i + "-" + j);
    }
    const got: string[] = [];
    forEachBoxPair(boxes, 64, (i, j) => got.push(i + "-" + j));
    expect(got.length).toBe(exp.size);
    expect(new Set(got)).toEqual(exp);
  });
});

describe("forEachBoxPair with oversized boxes", () => {
  const pairs = (boxes: { x0: number; y0: number; x1: number; y1: number }[]) => {
    const got: string[] = [];
    forEachBoxPair(boxes, 128, (i, j) => got.push(`${i}-${j}`));
    return got.sort();
  };
  it("a 1e6 x 1e6 box completes fast and still pairs with everything it touches", () => {
    const boxes = [
      { x0: 0, y0: 0, x1: 1e6, y1: 1e6 },
      { x0: 10, y0: 10, x1: 50, y1: 50 },
      { x0: 900000, y0: 900000, x1: 900010, y1: 900010 },
      { x0: 2e6, y0: 2e6, x1: 2e6 + 5, y1: 2e6 + 5 },
    ];
    const t0 = performance.now();
    expect(pairs(boxes)).toEqual(["0-1", "0-2"]);
    expect(performance.now() - t0).toBeLessThan(200);
  });
  it("two huge boxes are reported once, with i < j, and small pairs still work", () => {
    const boxes = [
      { x0: 0, y0: 0, x1: 1e6, y1: 1e6 },
      { x0: 5, y0: 5, x1: 8, y1: 8 },
      { x0: 500, y0: 500, x1: 2e6, y1: 2e6 },
      { x0: 6, y0: 6, x1: 9, y1: 9 },
    ];
    expect(pairs(boxes)).toEqual(["0-1", "0-2", "0-3", "1-3"]);
  });
  it("infinite and NaN boxes neither hang nor throw", () => {
    const boxes = [{ x0: -Infinity, y0: -Infinity, x1: Infinity, y1: Infinity }, { x0: 0, y0: 0, x1: 5, y1: 5 }, { x0: NaN, y0: 0, x1: NaN, y1: 5 }];
    expect(pairs(boxes)).toEqual(["0-1"]);
  });
  it("a box at the cell limit is still bucketed (same result either way)", () => {
    const w = MAX_BOX_CELLS * 128 - 1;
    expect(pairs([{ x0: 0, y0: 0, x1: w, y1: 10 }, { x0: 100, y0: 0, x1: 120, y1: 5 }])).toEqual(["0-1"]);
  });
});
