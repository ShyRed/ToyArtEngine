import { assert, assertEquals, assertThrows } from "@std/assert";
import { field, isToyArtError } from "@toyart/core";
import { defineGenerator } from "./generator.ts";

const ring = defineGenerator({
  name: "testRing",
  version: 1,
  doc: "Test.",
  params: { count: field.integer({ default: 3, min: 1, max: 8 }) },
  run: (seed, { count }) => ({ seed, count }),
});

Deno.test("defineGenerator: id is name@version and the result is frozen", () => {
  assertEquals(ring.id, "testRing@1");
  assertEquals(defineGenerator({ ...ring, version: 4 }).id, "testRing@4");
  assert(Object.isFrozen(ring));
});

Deno.test("defineGenerator: TAE7902 for a name that is not camelCase", () => {
  for (const name of ["Bad-Name", "BadName", "bad name", "", "1ring", "ring_two"]) {
    const error = assertThrows(() => defineGenerator({ ...ring, name }));
    assert(isToyArtError(error, "TAE7902"), name);
  }
});

Deno.test("defineGenerator: TAE7902 for a version that is not an integer >= 1", () => {
  for (const version of [0, -1, 1.5, Number.NaN, Infinity]) {
    const error = assertThrows(() => defineGenerator({ ...ring, version }));
    assert(isToyArtError(error, "TAE7902"), String(version));
  }
});
