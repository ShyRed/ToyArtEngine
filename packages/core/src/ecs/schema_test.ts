import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, type ToyArtError } from "../errors/toyart_error.ts";
import { defineComponent } from "./component.ts";
import { createData, validateData } from "./field_values.ts";
import { defineResource } from "./resource.ts";
import { field, type FieldDef, type Fields, type FieldsData } from "./schema.ts";

/** One field of every kind, with non-trivial options. */
const everyKind = {
  speed: field.number({ default: 2, min: 0, max: 10, step: 0.5, unit: "m/s", doc: "Speed." }),
  count: field.integer({ default: 3, min: 0, max: 9 }),
  enabled: field.boolean({ default: true }),
  label: field.string({ default: "toy", maxLength: 16 }),
  mode: field.enum(["walk", "run"], { default: "run" }),
  version: field.literal(2),
  tint: field.color({ default: "felt-grass" }),
  key: field.hex({ default: "#FFAA00" }),
  flat: field.vec2({ default: { x: 1, y: 2 } }),
  position: field.vec3({ unit: "m" }),
  rotation: field.quat(),
  bounce: field.range({ default: [0.5, 1.5], min: 0, max: 4 }),
  target: field.entity(),
  cooldownEnd: field.tick(),
  path: field.list(field.vec2(), { maxLength: 4, default: [{ x: 1, y: 1 }] }),
  look: field.object({ yaw: field.number(), pitch: field.number({ default: -30 }) }),
  weights: field.record(field.number({ default: 1 }), { keys: ["a", "b"] }),
  extra: field.record(field.boolean()),
  shape: field.variant("type", {
    box: { size: field.vec3({ default: { x: 1, y: 1, z: 1 } }) },
    sphere: { radius: field.number({ default: 0.5, min: 0 }) },
  }, { default: "box" }),
  note: field.optional(field.string()),
} satisfies Fields;

function expectFieldError(build: () => unknown, pathPart: string): ToyArtError {
  const error = assertThrows(build);
  assert(isToyArtError(error, "TAE1005"), `expected TAE1005, got ${error}`);
  assert(error.what.includes(pathPart), `"${error.what}" should name "${pathPart}"`);
  return error;
}

Deno.test("field builders fill their documented defaults", () => {
  assertEquals(field.number().default, 0);
  assertEquals(field.integer().default, 0);
  assertEquals(field.boolean().default, false);
  assertEquals(field.string().default, "");
  assertEquals(field.enum(["a", "b"]).default, "a");
  assertEquals(field.color().default, "cream");
  assertEquals(field.hex().default, "#000000");
  assertEquals(field.vec2().default, { x: 0, y: 0 });
  assertEquals(field.vec3().default, { x: 0, y: 0, z: 0 });
  assertEquals(field.quat().default, { x: 0, y: 0, z: 0, w: 1 });
  assertEquals(field.range().default, [0, 0]);
  assertEquals(field.list(field.number(), { maxLength: 3 }).default, []);
  assertEquals(createData({ target: field.entity(), end: field.tick() }), {
    target: null,
    end: -1,
  });
  assertEquals(createData({ note: field.optional(field.string()) }), {});
});

Deno.test("field descriptors are plain JSON data", () => {
  const descriptors = JSON.parse(JSON.stringify(everyKind));
  assertEquals(descriptors, everyKind);
  assertEquals(structuredClone(everyKind), everyKind);
});

Deno.test("schema defaults: createData fills every kind", () => {
  const data = createData(everyKind);
  assertEquals(data, {
    speed: 2,
    count: 3,
    enabled: true,
    label: "toy",
    mode: "run",
    version: 2,
    tint: "felt-grass",
    key: "#FFAA00",
    flat: { x: 1, y: 2 },
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    bounce: [0.5, 1.5],
    target: null,
    cooldownEnd: -1,
    path: [{ x: 1, y: 1 }],
    look: { yaw: 0, pitch: -30 },
    weights: { a: 1, b: 1 },
    extra: {},
    shape: { type: "box", size: { x: 1, y: 1, z: 1 } },
  });
  assertEquals(validateData(everyKind, data), []);
});

Deno.test("invariant 1: every field kind round-trips through JSON and structuredClone", () => {
  const data: FieldsData<typeof everyKind> = createData(everyKind, {
    speed: 4.5,
    target: 7 as never,
    cooldownEnd: 120,
    path: [{ x: 1, y: 2 }, { x: 3, y: 4 }],
    extra: { open: true },
    shape: { type: "sphere", radius: 2 },
    note: "hello",
  });
  const viaJson = JSON.parse(JSON.stringify(data));
  assertEquals(viaJson, data);
  assertEquals(structuredClone(data), data);
  assertEquals(validateData(everyKind, viaJson), []);
});

Deno.test("validation collects every problem at once", () => {
  const problems = validateData(everyKind, {
    ...createData(everyKind),
    speed: 11,
    count: 1.5,
    label: 5,
    mode: "rnu",
    rotation: { x: 0, y: 0, z: 0, w: 2 },
  }, "toy");
  assertEquals(problems.map((p) => p.path), [
    "toy.speed",
    "toy.count",
    "toy.label",
    "toy.mode",
    "toy.rotation",
  ]);
  assertEquals(problems[0].message, "11 is above the maximum 10");
  assertEquals(
    problems[3].message,
    'expected one of "walk" or "run", received "rnu" (did you mean "run"?)',
  );
});

Deno.test("an unknown field is a problem with a did-you-mean hint", () => {
  const problems = validateData(everyKind, { ...createData(everyKind), sped: 3 });
  assertEquals(problems.length, 1);
  assertEquals(problems[0].path, "sped");
  assertEquals(problems[0].message, 'unknown field "sped" (did you mean "speed"?)');
});

Deno.test("field builders validate their options eagerly (TAE1005)", () => {
  expectFieldError(() => field.number({ default: 5, max: 1 }), "field.number()");
  expectFieldError(() => field.number({ min: 2, max: 1 }), "field.number()");
  expectFieldError(() => field.number({ default: Number.NaN }), "field.number()");
  expectFieldError(() => field.number({ step: 0 }), "field.number()");
  expectFieldError(() => field.integer({ default: 1.5 }), "field.integer()");
  expectFieldError(() => field.integer({ default: -1, min: 0 }), "field.integer()");
  expectFieldError(() => field.enum([] as unknown as ["a"]), "field.enum()");
  expectFieldError(() => field.enum(["a", "a"]), "field.enum()");
  expectFieldError(() => field.enum(["a", "b"], { default: "c" as "a" }), "field.enum()");
  expectFieldError(() => field.string({ maxLength: -1 }), "field.string()");
  expectFieldError(() => field.string({ default: "toolong", maxLength: 3 }), "field.string()");
  expectFieldError(() => field.hex({ default: "#12" }), "field.hex()");
  expectFieldError(() => field.color({ default: "Not A Slot" }), "field.color()");
  expectFieldError(() => field.quat({ default: { x: 0, y: 0, z: 0, w: 2 } }), "field.quat()");
  expectFieldError(() => field.range({ default: [2, 1] }), "field.range()");
  expectFieldError(() => field.list(field.number(), { maxLength: -1 }), "field.list()");
  expectFieldError(
    () => field.list(field.number(), { maxLength: 1, default: [1, 2] }),
    "field.list()",
  );
  expectFieldError(
    () => field.variant("type", { box: {} }, { default: "ball" as "box" }),
    "field.variant()",
  );
  expectFieldError(
    () => field.variant("type", { box: { type: field.string() } }, { default: "box" }),
    "field.variant().box",
  );
});

Deno.test("defineComponent checks raw field descriptors with full paths (TAE1005)", () => {
  const broken = { kind: "number", default: 5, max: 1 } as FieldDef;
  const error = expectFieldError(
    () => defineComponent("gauge", { doc: "A gauge.", fields: { level: broken } }),
    "gauge.level",
  );
  assertEquals(
    error.what,
    'Field "gauge.level": default is invalid (gauge.level: 5 is above the maximum 1).',
  );
  expectFieldError(
    () =>
      defineComponent("gauge", {
        doc: "A gauge.",
        fields: { level: { kind: "slider" } as unknown as FieldDef },
      }),
    "gauge.level",
  );
});

Deno.test("Component and Resource names follow the name rule (TAE1004)", () => {
  for (const name of ["Mover", "my-mover", "mover.speed", "1mover", "", "id"]) {
    const error = assertThrows(() => defineComponent(name, { doc: "x", fields: {} }));
    assert(isToyArtError(error, "TAE1004"), `"${name}" should be rejected`);
  }
  const idError = assertThrows(() => defineComponent("id", { doc: "x", fields: {} }));
  assert(isToyArtError(idError) && idError.why.includes('may not be named "id"'));
  assertThrows(() => defineResource("Board", { doc: "x", create: () => 1 }), Error, "TAE1004");
  assertEquals(defineComponent("mover2D", { doc: "ok", fields: {} }).name, "mover2D");
});

Deno.test("a tag Component has data type {}", () => {
  const Tag = defineComponent("sleepy", { doc: "Tag.", fields: {} });
  const data: FieldsData<typeof Tag.fields> = createData(Tag.fields);
  assertEquals(data, {});
});
