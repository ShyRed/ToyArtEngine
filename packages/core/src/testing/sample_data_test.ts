/**
 * `sampleData` (M04 §5.4): seeded, valid, mostly non-default data for every core field kind, some
 * number fields `-0`, never a non-finite number; the same seed gives the same data.
 *
 * @module
 */

import { assert, assertEquals, assertNotEquals } from "@std/assert";
import type { EntityId } from "../ecs/entity.ts";
import { createData, validateData } from "../ecs/field_values.ts";
import { field } from "../ecs/schema.ts";
import { sampleData } from "./sample_data.ts";

const fields = {
  speed: field.number({ default: 2, min: 0, max: 5 }),
  offset: field.number(),
  steps: field.integer({ default: 1, min: 1, max: 3 }),
  on: field.boolean(),
  label: field.string({ maxLength: 4 }),
  mesh: field.assetId("mesh"),
  uid: field.stableId(),
  mode: field.enum(["walk", "run"], { default: "walk" }),
  version: field.literal(1),
  tint: field.color(),
  hex: field.hex(),
  at: field.vec3(),
  uv: field.vec2(),
  facing: field.quat(),
  span: field.range({ default: [0, 1], min: -1, max: 1 }),
  target: field.entity(),
  endsAt: field.tick(),
  items: field.list(field.object({ who: field.entity(), w: field.number() }), { maxLength: 2 }),
  slots: field.record(field.number(), { keys: ["a", "b"] }),
  open: field.record(field.integer()),
  shape: field.variant("type", {
    box: { size: field.number({ default: 1, min: 0.1 }) },
    ball: { radius: field.number({ default: 1, min: 0.1 }) },
  }, { default: "box" }),
  maybe: field.optional(field.number({ min: 0, max: 1 })),
};

/** Every number in a value, nested ones included. */
function numbers(value: unknown, out: number[] = []): number[] {
  if (typeof value === "number") out.push(value);
  else if (typeof value === "object" && value !== null) {
    for (const item of Object.values(value)) numbers(item, out);
  }
  return out;
}

Deno.test("sampleData is valid for every seed, has -0 somewhere and no non-finite numbers", () => {
  let sawNegativeZero = false;
  for (let seed = 0; seed < 50; seed++) {
    const data = sampleData(fields, seed, { entity: 3 as EntityId });
    assertEquals(validateData(fields, data), [], `seed ${seed}`);
    assertEquals(createData(fields, data as never), data, "complete: nothing left to fill");
    const all = numbers(data);
    assert(all.every(Number.isFinite));
    if (all.some((value) => Object.is(value, -0))) sawNegativeZero = true;
    assertEquals(data.target, 3);
  }
  assert(sawNegativeZero);
});

Deno.test("sampleData is deterministic per seed and mostly non-default", () => {
  assertEquals(sampleData(fields, 7), sampleData(fields, 7));
  assertNotEquals(sampleData(fields, 7), sampleData(fields, 8));
  const data = sampleData(fields, 7);
  assertEquals([data.on, data.mode, (data.shape as { type: string }).type], [true, "run", "ball"]);
  assertEquals(data.target, null, "entity fields default to null");
  assert(data.maybe !== undefined, "optional fields are present");
});
