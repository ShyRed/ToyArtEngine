/**
 * `normalizeDocumentValue` (M04 §3.3, D1, D16): a deep copy in the JSON data model; `-0` and
 * non-finite numbers with their path options; lone surrogates, banned keys, unsafe integers and
 * non-plain objects are TAE7208 problems with paths; a 10 000-deep array is walked without a stack
 * overflow.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { ValidationProblem } from "@toyart/core";
import { DEFAULT_DOCUMENT_LIMITS } from "./document_limits.ts";
import { normalizeDocumentValue, type NormalizeOptions } from "./normalize.ts";

function normalize(value: unknown, options?: NormalizeOptions) {
  const problems: ValidationProblem[] = [];
  const result = normalizeDocumentValue(value, problems, "", options);
  return { result, problems, paths: problems.map((problem) => problem.path) };
}

Deno.test("a deep copy: plain values unchanged, undefined keys dropped, key order kept", () => {
  const input = { b: 1, a: { list: [1, "x", true, null], skip: undefined }, c: "text" };
  const { result, problems } = normalize(input);
  assertEquals(problems, []);
  assertEquals(result, { b: 1, a: { list: [1, "x", true, null] }, c: "text" });
  assertEquals(Object.keys(result as object), ["b", "a", "c"]);
  assert(result !== input && (result as typeof input).a !== input.a);
  assertEquals(Object.hasOwn((result as typeof input).a, "skip"), false);
});

Deno.test("-0 becomes 0; negativeZero: path records where", () => {
  const value = { x: -0, list: [0, -0], nested: { y: -0 } };
  const zero = normalize(value);
  assert(Object.is((zero.result as typeof value).x, 0));
  const paths: string[] = [];
  const recorded = normalize(value, { negativeZero: "path", negativeZeroPaths: paths });
  assertEquals(recorded.problems, []);
  assertEquals(paths, ["x", "list[1]", "nested.y"]);
  assert(Object.is((recorded.result as typeof value).list[1], 0));
});

Deno.test("non-finite numbers: TAE7208 by default; strings with nonFinite: string", () => {
  const value = { a: Number.NaN, b: [Infinity, -Infinity], c: 1 };
  const errors = normalize(value);
  assertEquals(errors.paths, ["a", "b[0]", "b[1]"]);
  assert(errors.problems.every((problem) => problem.message.startsWith("TAE7208")));
  const paths: string[] = [];
  const spelled = normalize(value, { nonFinite: "string", nonFinitePaths: paths });
  assertEquals(spelled.problems, []);
  assertEquals(spelled.result, { a: "NaN", b: ["Infinity", "-Infinity"], c: 1 });
  assertEquals(paths, ["a", "b[0]", "b[1]"]);
});

Deno.test("lone surrogates in strings and keys are TAE7208; well-formed non-BMP text is fine", () => {
  const { paths, result } = normalize({
    ok: "\u{1F600} café",
    lone: "a\uD800b",
    low: "\uDC00",
    ["k\uD83D"]: 1,
  });
  assertEquals(paths.sort(), ["k\uD83D", "lone", "low"]);
  assertEquals((result as Record<string, unknown>).ok, "\u{1F600} café");
});

Deno.test("the keys __proto__, constructor and prototype are TAE7208 anywhere (D16)", () => {
  const hostile = JSON.parse(
    '{"a": {"__proto__": {"x": 1}}, "list": [{"constructor": 1}], "prototype": 2, "fine": 3}',
  );
  const { paths, result } = normalize(hostile);
  assertEquals(paths.sort(), ["a.__proto__", "list[0].constructor", "prototype"]);
  assertEquals(result, { a: {}, list: [{}], fine: 3 });
  assertEquals(Object.getPrototypeOf((result as { a: object }).a), Object.prototype);
});

Deno.test("integral numbers outside ±(2^53 − 1) are TAE7208; safe extremes and fractions pass", () => {
  const { paths } = normalize({
    max: Number.MAX_SAFE_INTEGER,
    min: -Number.MAX_SAFE_INTEGER,
    fraction: 1e7 + 0.1,
    over: 2 ** 53,
    under: -(2 ** 53),
    huge: 1e300,
  });
  assertEquals(paths, ["over", "under", "huge"]);
});

Deno.test("non-JSON values are TAE7208 with a description", () => {
  class Point {
    x = 1;
  }
  const { problems } = normalize({
    fn: () => 1,
    sym: Symbol("s"),
    big: 1n,
    bytes: new Uint8Array(2),
    map: new Map(),
    set: new Set(),
    date: new Date(0),
    point: new Point(),
    hole: [undefined],
  });
  assertEquals(problems.map((problem) => problem.path), [
    "fn",
    "sym",
    "big",
    "bytes",
    "map",
    "set",
    "date",
    "point",
    "hole[0]",
  ]);
  assert(problems[3].message.includes("typed array"));
  assert(problems[7].message.includes("class instance"));
  const nullPrototype = Object.assign(Object.create(null), { a: 1 });
  assertEquals(normalize(nullPrototype).problems, [], "null-prototype objects are plain");
});

Deno.test("a 10 000-deep array is walked without recursion (and depth is a limit)", () => {
  let deep: unknown = 1;
  for (let i = 0; i < 10_000; i++) deep = [deep];
  const allowed = normalize(deep, { limits: { ...DEFAULT_DOCUMENT_LIMITS, maxDepth: 20_000 } });
  assertEquals(allowed.problems, []);
  const limited = normalize(deep);
  assertEquals(limited.problems.length, 1);
  assert(limited.problems[0].message.startsWith("TAE7210: limit maxDepth"));
});

Deno.test("the path argument prefixes every problem path", () => {
  const problems: ValidationProblem[] = [];
  normalizeDocumentValue({ a: Number.NaN }, problems, "entities[2].mesh");
  assertEquals(problems.map((problem) => problem.path), ["entities[2].mesh.a"]);
});
