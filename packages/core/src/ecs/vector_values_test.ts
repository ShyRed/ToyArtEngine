import { assert, assertEquals, assertStrictEquals } from "@std/assert";
import { createData } from "./field_values.ts";
import { field } from "./schema.ts";
import { quatValue, vec2Value, vec3Value } from "./vector_values.ts";

const fields = {
  offset: field.vec2(),
  position: field.vec3({ default: { x: 1, y: 2, z: 3 } }),
  rotation: field.quat(),
};

Deno.test("vector Component values are plain objects with exactly their keys", () => {
  const data = createData(fields, { position: { y: 5.5 } });
  for (const value of [data.offset, data.position, data.rotation]) {
    assertStrictEquals(Object.getPrototypeOf(value), Object.prototype);
    assertStrictEquals(value.constructor, Object);
  }
  assertEquals(data.position, { x: 1, y: 5.5, z: 3 });
  assertEquals(Object.keys(data.rotation), ["x", "y", "z", "w"]);
  assertEquals(JSON.stringify(data.offset), '{"x":0,"y":0}');
  assertEquals(structuredClone(data.rotation), { x: 0, y: 0, z: 0, w: 1 });
});

Deno.test("vector values do not share a hidden class with literals of the same keys", () => {
  // Only observable through V8 (vector_values_alloc_test.ts gates the allocation); here: the
  // constructors produce independent objects whose prototype is Object.prototype.
  const a = vec3Value(1, 2, 3);
  const b = vec3Value(1, 2, 3);
  assert(a !== b);
  assertEquals(a, { x: 1, y: 2, z: 3 });
  assertEquals(vec2Value(0.5, -1), { x: 0.5, y: -1 });
  assertEquals(quatValue(0, 0, 0, 1), { x: 0, y: 0, z: 0, w: 1 });
});

Deno.test("an invalid vector init keeps its extra keys and wrong values for validation", () => {
  const data = createData(fields, {
    position: { x: "1", extra: true } as unknown as { x: number },
  });
  assertEquals(data.position as unknown, { extra: true, x: "1", y: 2, z: 3 });
});
