/**
 * The path-based leaf diff (M04 §3.4, D3, WLD-05): leaf paths collapse array indices and count
 * emptied containers; a move covers sub-paths only when its target exists; removals cover
 * sub-paths; a dropped field is caught even when an equal value survives elsewhere.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { ValidationProblem } from "../errors/toyart_error.ts";
import { checkNoDroppedLeaves, leafPaths } from "./leaf_paths.ts";

function diff(
  before: unknown,
  after: unknown,
  declared: { moves?: Record<string, string>; removes?: string[] } = {},
): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  checkNoDroppedLeaves(before, after, declared, "test 1 -> 2", problems);
  return problems;
}

Deno.test("leafPaths: sorted, de-duplicated, indices collapsed, empty containers counted", () => {
  assertEquals(
    leafPaths({
      name: "shelf",
      entities: [{ id: "a", mesh: { color: "red" } }, { id: "b", tags: [] }],
      componentVersions: { mover: 2 },
      extra: {},
      none: null,
      skipped: undefined,
    }),
    [
      "componentVersions.mover",
      "entities[].id",
      "entities[].mesh.color",
      "entities[].tags",
      "extra",
      "name",
      "none",
    ],
  );
  assertEquals(leafPaths(3), [""]);
  assertEquals(leafPaths([]), [""]);
  assertEquals(leafPaths([[1], [2, 3]]), ["[][]"]);
});

Deno.test("leafPaths walks a 10 000-deep value without recursion", () => {
  let value: unknown = 1;
  for (let i = 0; i < 10_000; i++) value = [value];
  assertEquals(leafPaths(value), ["[]".repeat(10_000)]);
});

Deno.test("unchanged leaves pass; values may change", () => {
  assertEquals(diff({ a: 1, b: { c: "x" } }, { a: 2, b: { c: "y" }, added: true }), []);
});

Deno.test("a dropped field is reported with its path and the label", () => {
  const problems = diff({ speed: 4, name: "toy" }, { name: "toy" });
  assertEquals(problems.map((problem) => problem.path), ["speed"]);
  assert(problems[0].message.startsWith("dropped by test 1 -> 2"));
});

Deno.test("a move covers sub-paths when its target exists", () => {
  const before = { style: { blend: [{ weight: 1, preset: "diorama" }] }, name: "x" };
  const after = { settings: { style: { blend: [{ weight: 1, preset: "diorama" }] } }, name: "x" };
  assertEquals(diff(before, after, { moves: { style: "settings.style" } }), []);
  assertEquals(diff({ speed: 1 }, { maxSpeed: 1 }, { moves: { speed: "maxSpeed" } }), []);
});

Deno.test("a declared move whose target is missing from the output is reported", () => {
  const problems = diff({ speed: 1 }, { velocity: 1 }, { moves: { speed: "maxSpeed" } });
  assertEquals(problems.map((problem) => problem.path), ["speed"]);
  assert(problems[0].message.includes('"maxSpeed"'));
});

Deno.test("a move of a field the input lacks is no error (compact documents)", () => {
  assertEquals(diff({ name: "x" }, { name: "x" }, { moves: { speed: "maxSpeed" } }), []);
});

Deno.test("removals cover sub-paths and list items", () => {
  const before = { legacy: { a: 1, b: [2] }, points: [{ x: 1, w: 3 }] };
  const after = { points: [{ x: 1 }] };
  assertEquals(diff(before, after, { removes: ["legacy", "points[].w"] }), []);
  assertEquals(diff(before, after, { removes: ["legacy"] }).map((p) => p.path), ["points[].w"]);
});

Deno.test("a prefix that is not a path boundary does not cover", () => {
  const problems = diff({ speedy: 1 }, {}, { removes: ["speed"] });
  assertEquals(problems.map((problem) => problem.path), ["speedy"]);
});

Deno.test("a dropped field is caught even when an equal value survives elsewhere", () => {
  // The migration drops `enabled: true` and `count: 0`; other true/0 leaves survive.
  const before = { enabled: true, count: 0, other: { flag: true, zero: 0 } };
  const after = { other: { flag: true, zero: 0 } };
  assertEquals(diff(before, after).map((problem) => problem.path), ["count", "enabled"]);
});

Deno.test("emptied containers count: replacing [] by nothing is a drop", () => {
  assertEquals(diff({ tags: [], meta: {} }, {}).map((problem) => problem.path), ["meta", "tags"]);
  assertEquals(diff({ tags: [] }, { tags: [] }), []);
});
