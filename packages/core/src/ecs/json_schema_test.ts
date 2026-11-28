/**
 * `fieldsJsonSchema` (M04 §4.5, DEV-15): the rules of the Style Preset schema writer plus vectors,
 * entity references, Tick numbers and the Asset ID / Stable ID patterns; `authored` drops runtime
 * fields and `required`; `patch` allows null for optional fields; keys come in canonical order.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { fieldsJsonSchema } from "./json_schema.ts";
import { field } from "./schema.ts";

const fields = {
  speed: field.number({ default: 2, min: 0, max: 10, unit: "m/s", doc: "Top speed." }),
  steps: field.integer({ default: 1, min: 1 }),
  type: field.enum(["a", "b"], { default: "a" }),
  position: field.vec3(),
  facing: field.quat(),
  target: field.entity(),
  endsAt: field.tick(),
  mesh: field.assetId("mesh"),
  graph: field.assetId("animationGraph"),
  anyAsset: field.assetId(),
  uid: field.stableId(),
  texture: field.optional(field.assetId("texture")),
  spin: field.number({ runtime: true, doc: "State: current spin." }),
  shape: field.variant("kind", {
    box: { size: field.number({ default: 1 }) },
    ball: { radius: field.number({ default: 1 }) },
  }, { default: "box" }),
  limits: field.range({ default: [0, 1], min: 0 }),
};

type Schema = Record<string, unknown> & { properties: Record<string, Record<string, unknown>> };

Deno.test("full (save) schema: every non-optional field required, runtime fields included", () => {
  const schema = fieldsJsonSchema(fields, { doc: "A rig.", authored: false }) as Schema;
  assertEquals(schema.type, "object");
  assertEquals(schema.description, "A rig.");
  assertEquals(schema.additionalProperties, false);
  const required = schema.required as string[];
  assert(required.includes("spin") && required.includes("endsAt"));
  assert(!required.includes("texture"), "optional fields are not required");
  assertEquals(schema.properties.speed, {
    description: "Top speed. Unit: m/s.",
    maximum: 10,
    minimum: 0,
    type: "number",
  });
  assertEquals(schema.properties.endsAt, { minimum: -1, type: "integer" });
  assertEquals(schema.properties.position, {
    type: "object",
    additionalProperties: false,
    properties: { x: { type: "number" }, y: { type: "number" }, z: { type: "number" } },
    required: ["x", "y", "z"],
  });
  assertEquals(schema.properties.facing.required as string[], ["x", "y", "z", "w"]);
  assertEquals(schema.properties.target.type, ["string", "null"]);
  assertEquals(schema.properties.limits.prefixItems, [
    { minimum: 0, type: "number" },
    { minimum: 0, type: "number" },
  ]);
  assertEquals((schema.properties.shape.oneOf as Schema[]).length, 2);
});

Deno.test("authored schema: runtime fields excluded, nothing required, tick fields gone", () => {
  const schema = fieldsJsonSchema(fields, { authored: true }) as Schema;
  assertEquals(schema.required, undefined);
  assert(!("spin" in schema.properties) && !("endsAt" in schema.properties));
  assert("speed" in schema.properties && "texture" in schema.properties);
  const box = (schema.properties.shape.oneOf as Schema[])[0];
  assertEquals(box.required, ["kind"], "a written variant always carries its tag");
});

Deno.test("patch schema: optional fields accept null (unset), variant tags are optional", () => {
  const schema = fieldsJsonSchema(fields, { authored: true, patch: true }) as Schema;
  const texture = schema.properties.texture.anyOf as Record<string, unknown>[];
  assertEquals(texture[1], { type: "null" });
  assertEquals(texture[0].type, "string");
  assert(Array.isArray(schema.properties.shape.anyOf));
  assertEquals(schema.properties.speed.anyOf, undefined, "required fields never accept null");
});

Deno.test("string formats become patterns that match exactly what validation accepts", () => {
  const schema = fieldsJsonSchema(fields, { authored: false }) as Schema;
  const pattern = (name: string) => new RegExp(schema.properties[name].pattern as string, "u");
  for (
    const [name, good, bad] of [
      ["mesh", ["", "mesh.toy-car"], ["texture.felt", "mesh.Toy", "mesh."]],
      ["graph", ["anim.windup-toy"], ["animationGraph.windup", "mesh.toy"]],
      ["anyAsset", ["data.dialogue", "level.shelf-one"], ["sound.beep"]],
      ["uid", ["", "crate-1", "crate-1/lid"], ["root", "root/lid", "a:b", "Crate"]],
      ["target", ["player", "~12", "root", "/player", "gear/arm"], ["~0", "Bad Id", "a:b"]],
    ] as const
  ) {
    for (const value of good) assert(pattern(name).test(value), `${name} accepts "${value}"`);
    for (const value of bad) assert(!pattern(name).test(value), `${name} rejects "${value}"`);
  }
  assertEquals(schema.properties.uid.maxLength, 512);
  assertEquals(schema.properties.mesh.maxLength, 96);
});

Deno.test("keys are written in canonical document order at every level", () => {
  const schema = fieldsJsonSchema(fields, { doc: "x", authored: false });
  const check = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(check);
    if (typeof value !== "object" || value === null) return;
    const keys = Object.keys(value);
    const expected = [...keys].sort((a, b) => {
      if (a === "type" || b === "type") return a === "type" ? -1 : 1;
      return a < b ? -1 : a > b ? 1 : 0;
    });
    assertEquals(keys, expected);
    Object.values(value).forEach(check);
  };
  check(schema);
  assertEquals(
    Object.keys((schema as Schema).properties)[0],
    "type",
    "a field named type comes first",
  );
});
