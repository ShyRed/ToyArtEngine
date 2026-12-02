import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { type GeneratedMesh, validateGeneratedMesh } from "../mesh/mesh_data.ts";
import { toyPrimitive } from "./toy_primitive_generator.ts";

const registry = createGeneratorRegistry([toyPrimitive as never]);
const run = (params: Record<string, unknown>) =>
  registry.run<GeneratedMesh>("toyPrimitive", 1, params);

Deno.test("every shape fits its size box, pivot bottom-center", () => {
  const size = { x: 0.8, y: 1.2, z: 0.6 };
  for (const shape of ["roundedBox", "cylinder", "pill", "blob", "lathe"]) {
    const mesh = run({ shape, size, noise: 0 });
    validateGeneratedMesh(mesh);
    assertEquals(mesh.parts[0].family, "vinyl");
    assertEquals(mesh.parts[0].slots, ["tomato"]);
    assertAlmostEquals(mesh.bounds.min.y, 0, 1e-5, shape);
    assertAlmostEquals(mesh.bounds.max.y, 1.2, 0.02, shape);
    assertAlmostEquals(mesh.bounds.max.x, 0.4, 0.02, shape);
    assertAlmostEquals(mesh.bounds.max.z, 0.3, 0.02, shape);
  }
});

Deno.test("a zero size fails with TAE7910", () => {
  const error = assertThrows(() => run({ size: { x: 0, y: 1, z: 1 } }));
  assert(isToyArtError(error) && error.code === "TAE7910");
});
