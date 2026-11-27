import { assert, assertEquals, assertFalse, assertStrictEquals } from "@std/assert";
import type { EntityId } from "./entity.ts";
import { copyData, createData, equalsData, mergeData, validateData } from "./field_values.ts";
import { field, type Fields } from "./schema.ts";

const shapeField = field.variant("type", {
  box: { size: field.vec3({ default: { x: 1, y: 1, z: 1 } }) },
  sphere: { radius: field.number({ default: 0.5, min: 0 }) },
}, { default: "box" });

const toy = {
  speed: field.number({ default: 3, min: 0 }),
  position: field.vec3(),
  rotation: field.quat(),
  bounce: field.range({ default: [0, 1] }),
  path: field.list(field.vec2(), { maxLength: 3 }),
  look: field.object({ yaw: field.number(), pitch: field.number({ default: -30 }) }),
  weights: field.record(field.number({ default: 1 }), { keys: ["a", "b"] }),
  tags: field.record(field.string()),
  shape: shapeField,
  note: field.optional(field.string()),
  target: field.entity(),
} satisfies Fields;

Deno.test("createData merges a deep partial init over the defaults", () => {
  const data = createData(toy, {
    position: { y: -0.3 },
    look: { yaw: 90 },
    weights: { b: 5 },
    shape: { type: "sphere" },
  });
  assertEquals(data.position, { x: 0, y: -0.3, z: 0 });
  assertEquals(data.look, { yaw: 90, pitch: -30 });
  assertEquals(data.weights, { a: 1, b: 5 });
  assertEquals(data.shape, { type: "sphere", radius: 0.5 });
  assertEquals(data.speed, 3);
  assertFalse("note" in data);
});

Deno.test("createData copies deeply: changing the init or the defaults later changes nothing", () => {
  const init = { position: { x: 1, y: 2, z: 3 }, path: [{ x: 1, y: 1 }] };
  const data = createData(toy, init);
  init.position.x = 99;
  init.path[0].x = 99;
  assertEquals(data.position.x, 1);
  assertEquals(data.path[0].x, 1);
  const other = createData(toy);
  other.rotation.w = 0;
  assertEquals(createData(toy).rotation.w, 1);
});

Deno.test("arrays are replaced whole, never merged item by item", () => {
  const data = createData(toy, { bounce: [2, 3], path: [{ x: 5, y: 5 }] });
  mergeData(toy, data, { path: [{ x: 1, y: 2 }, { x: 3, y: 4 }] });
  assertEquals(data.path, [{ x: 1, y: 2 }, { x: 3, y: 4 }]);
  assertEquals(data.bounce, [2, 3]);
});

Deno.test("mergeData patches in place and keeps nested objects", () => {
  const data = createData(toy);
  const position = data.position;
  mergeData(toy, data, { position: { y: 2 }, look: { pitch: 10 }, note: "hi", tags: { a: "b" } });
  assertStrictEquals(data.position, position);
  assertEquals(data.position, { x: 0, y: 2, z: 0 });
  assertEquals(data.look, { yaw: 0, pitch: 10 });
  assertEquals(data.note, "hi");
  assertEquals(data.tags, { a: "b" });
  mergeData(toy, data, { shape: { type: "sphere", radius: 2 } });
  assertEquals(data.shape, { type: "sphere", radius: 2 });
  mergeData(toy, data, { shape: { radius: 3 } as never });
  assertEquals(data.shape, { type: "sphere", radius: 3 });
});

Deno.test("validateData reports every kind's rule with paths and the prefix", () => {
  const value = {
    ...createData(toy),
    speed: -1,
    position: { x: 0, y: Number.NaN, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 3 },
    bounce: [2, 1],
    path: [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }],
    weights: { a: 1, c: 2 },
    shape: { type: "cone" },
    note: 4,
    target: 0,
  };
  const problems = validateData(toy, value, "entities[3].toy");
  assertEquals(problems.map((p) => [p.path, p.message]), [
    ["entities[3].toy.speed", "-1 is below the minimum 0"],
    ["entities[3].toy.position.y", "expected a finite number, received NaN"],
    ["entities[3].toy.rotation", "not a unit quaternion (length 3)"],
    ["entities[3].toy.bounce", "range start 2 is greater than its end 1"],
    ["entities[3].toy.path", "a list of 4 items is longer than maxLength 3"],
    ["entities[3].toy.weights.c", 'unexpected key "c" (did you mean "a" or "b"?)'],
    ["entities[3].toy.weights.b", 'missing key "b"'],
    [
      "entities[3].toy.shape.type",
      'expected one of "box" or "sphere", received "cone"',
    ],
    ["entities[3].toy.note", "expected a string, received 4"],
    [
      "entities[3].toy.target",
      "expected an EntityId (a positive safe integer) or null, received 0",
    ],
  ]);
});

Deno.test("validateData: primitives, colors, ticks, literals and non-objects", () => {
  const fields = {
    count: field.integer({ max: 3 }),
    end: field.tick(),
    on: field.boolean(),
    name: field.string({ maxLength: 2 }),
    tint: field.color(),
    key: field.hex(),
    version: field.literal("v1"),
  } satisfies Fields;
  const problems = validateData(fields, {
    count: 4,
    end: -2,
    on: "yes",
    name: "abc",
    tint: "Felt Grass",
    key: "#12345",
    version: "v2",
  });
  assertEquals(problems.map((p) => p.message), [
    "4 is above the maximum 3",
    "expected a Tick number (a safe integer >= -1), received -2",
    'expected a boolean, received "yes"',
    "a string of length 3 is longer than maxLength 2",
    'expected a palette slot id ("felt-grass") or "#RRGGBB", received "Felt Grass"',
    'expected "#RRGGBB", received "#12345"',
    'expected "v1", received "v2"',
  ]);
  assertEquals(validateData(fields, 5, "x")[0].message, "expected an object, received 5");
  assertEquals(validateData(fields, null, "x")[0].path, "x");
  assertEquals(validateData({ tint: field.color() }, { tint: "#a0B0c0" }), []);
});

Deno.test("validateData never throws, even for nonsense", () => {
  for (const value of [undefined, null, 3, "x", [], [1], { shape: 7 }, { path: "no" }]) {
    validateData(toy, value);
  }
});

Deno.test("equalsData compares by schema", () => {
  const a = createData(toy, { path: [{ x: 1, y: 2 }], tags: { k: "v" }, note: "n" });
  const b = createData(toy, { path: [{ x: 1, y: 2 }], tags: { k: "v" }, note: "n" });
  assert(equalsData(toy, a, b));
  b.path[0].y = 3;
  assertFalse(equalsData(toy, a, b));
  b.path[0].y = 2;
  b.tags.extra = "x";
  assertFalse(equalsData(toy, a, b));
  delete b.tags.extra;
  b.shape = { type: "sphere", radius: 0.5 };
  assertFalse(equalsData(toy, a, b));
  b.shape = { type: "box", size: { x: 1, y: 1, z: 1 } };
  delete b.note;
  assertFalse(equalsData(toy, a, b));
  b.note = "n";
  b.target = 4 as EntityId;
  assertFalse(equalsData(toy, a, b));
  b.target = null;
  assert(equalsData(toy, a, b));
});

Deno.test("copyData reuses the target's objects and handles lists, variants and optionals", () => {
  const from = createData(toy, {
    position: { x: 1, y: 2, z: 3 },
    path: [{ x: 1, y: 1 }, { x: 2, y: 2 }],
    tags: { a: "1" },
    shape: { type: "sphere", radius: 4 },
  });
  const into = createData(toy, {
    path: [{ x: 9, y: 9 }, { x: 9, y: 9 }, { x: 9, y: 9 }],
    tags: { b: "2" },
    note: "drop me",
  });
  const position = into.position;
  const firstStep = into.path[0];
  copyData(toy, from, into);
  assertEquals(into, from);
  assertStrictEquals(into.position, position);
  assertStrictEquals(into.path[0], firstStep);
  assertFalse("note" in into);
  // Copying again changes nothing and keeps equality.
  copyData(toy, from, into);
  assert(equalsData(toy, from, into));
  // Growing a list.
  from.path.push({ x: 3, y: 3 });
  copyData(toy, from, into);
  assertEquals(into.path.length, 3);
  assertEquals(into, from);
});
