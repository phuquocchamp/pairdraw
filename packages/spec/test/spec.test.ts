import { expect, test } from "vitest";
import { Patch } from "../src/index.ts";

test("patch parses and applies defaults", () => {
  const p = Patch.parse({ file: "/a.drawio", ops: [{ op: "addNode", id: "n1" }, { op: "layout" }] });
  expect(p.ops[0]).toMatchObject({ shape: "rect", label: "" });
  expect(p.ops[1]).toMatchObject({ algorithm: "verticalflow" });
});

test("rejects bad id", () => {
  expect(() => Patch.parse({ file: "/a.drawio", ops: [{ op: "remove", id: "a b" }] })).toThrow();
});

const ops = [{ op: "addNode", id: "a" }];
test.each(["/a.drawio", "/a/b c/D.DRAWIO", "/x/y.dio", "/x/y.DiO", "C:\\w\\a.drawio", "C:/w/a.drawio", "\\\\srv\\share\\a.drawio"])(
  "file accepts absolute %s",
  (file) => expect(Patch.safeParse({ file, ops }).success).toBe(true),
);
test.each(["a.drawio", "./a.drawio", "../a.drawio", "/a", "/a.drawio.md", "/a.xml", "", "/a.drawio/", "drawio", "~/a.drawio"])(
  "file rejects %j",
  (file) => expect(Patch.safeParse({ file, ops }).success).toBe(false),
);

test("style keys and values cannot smuggle extra keys", () => {
  const p = (op: object) => Patch.safeParse({ file: "/a.drawio", ops: [op] }).success;
  expect(p({ op: "addNode", id: "a", style: { fillColor: "#fff", rounded: "1" } })).toBe(true);
  expect(p({ op: "update", id: "a", style: { fillColor: null } })).toBe(true);
  expect(p({ op: "addNode", id: "a", style: { "a=b": "1" } })).toBe(false);
  expect(p({ op: "addNode", id: "a", style: { "a;b": "1" } })).toBe(false);
  expect(p({ op: "addNode", id: "a", style: { a: "1;b=2" } })).toBe(false);
  expect(p({ op: "addEdge", id: "e", source: "a", target: "b", style: { a: "1;b=2" } })).toBe(false);
  expect(p({ op: "update", id: "a", style: { "": "1" } })).toBe(false);
  expect(p({ op: "update", id: "a", style: { a: "x;y" } })).toBe(false);
});
