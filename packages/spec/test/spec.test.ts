import { expect, test } from "vitest";
import { Patch } from "../src/index.ts";

test("patch parses and applies defaults", () => {
  const p = Patch.parse({ file: "/a.drawio", ops: [{ op: "addNode", id: "n1" }, { op: "layout" }] });
  expect(p.ops[0]).toMatchObject({ shape: "rect", label: "" });
  expect(p.ops[1]).toMatchObject({ algorithm: "verticalflow" });
});

test("rejects bad id", () => {
  expect(() => Patch.parse({ file: "/a", ops: [{ op: "remove", id: "a b" }] })).toThrow();
});
