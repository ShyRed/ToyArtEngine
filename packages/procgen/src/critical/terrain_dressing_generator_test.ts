/**
 * `terrainDressing@1` (M12 §12.1): vertex and triangle counts, front faces up and out, skirts below
 * the lowest edge sample, Palette Slots from the materials (unknown names: felt-grass), the `step`
 * stride, a valid and deterministic mesh, and TAE7917 without terrain input.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { type CriticalOutputData, isToyArtError, type TerrainField } from "@toyart/core";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { type GeneratedMesh, validateGeneratedMesh } from "../mesh/mesh_data.ts";
import { hashGeneratedMesh } from "../mesh/mesh_hash.ts";
import { lowestEdgeHeight } from "./terrain_skirts.ts";
import { terrainDressing } from "./terrain_dressing_generator.ts";

const registry = createGeneratorRegistry([terrainDressing as never]);

/** A sloped terrain: grass on the left half, sand on the right, one "lava" sample. */
function terrain(samples: number): TerrainField {
  const heights = new Float32Array(samples * samples);
  const materials = new Uint8Array(samples * samples);
  for (let z = 0; z < samples; z++) {
    for (let x = 0; x < samples; x++) {
      heights[z * samples + x] = 1 + x * 0.05 + Math.sin(z * 0.3);
      materials[z * samples + x] = x < samples / 2 ? 0 : 1;
    }
  }
  materials[0] = 2;
  return { samples, heights, materials, materialNames: ["grass", "sand", "lava"] };
}

function dress(
  field: TerrainField,
  params: Record<string, unknown> = {},
  stepId = "ground",
): GeneratedMesh {
  const critical: Record<string, CriticalOutputData> = {
    [stepId]: { kind: "terrain", data: field },
  };
  return registry.run<GeneratedMesh>("terrainDressing", 1, params, { critical });
}

/** Every triangle's face normal agrees with its first vertex normal (front faces outward). */
function assertFrontFacing(mesh: GeneratedMesh): void {
  const part = mesh.parts[0];
  const p = part.positions, n = part.normals, ix = part.indices;
  for (let t = 0; t < ix.length; t += 3) {
    const [a, b, c] = [ix[t] * 3, ix[t + 1] * 3, ix[t + 2] * 3];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    assert(fx * n[a] + fy * n[a + 1] + fz * n[a + 2] > 0, `triangle ${t / 3} faces inward`);
  }
}

Deno.test("a 65-sample terrain gives a valid felt mesh with skirts, facing out", () => {
  const field = terrain(65);
  const mesh = dress(field);
  validateGeneratedMesh(mesh);
  assertEquals(mesh.parts.length, 1);
  const part = mesh.parts[0];
  assertEquals(part.family, "felt");
  assertFrontFacing(mesh);
  // 64 × 64 cells; the mixed ones (along the material border and at the lava corner) split.
  assert(part.indices.length / 3 > 64 * 64 * 2 + 4 * 64 * 2);
  assertAlmostEquals(mesh.bounds.min.x, -32, 1e-5);
  assertAlmostEquals(mesh.bounds.max.z, 32, 1e-5);
  assertAlmostEquals(mesh.bounds.min.y, lowestEdgeHeight(field) - 1.5, 1e-5);
  assertEquals([...part.slots].sort(), ["felt-grass", "soil", "warm-paper"]);
});

Deno.test("vertices sit on the samples and take their material's slot", () => {
  const field = terrain(5);
  const part = dress(field, { materials: { sand: "sun-yellow" } }).parts[0];
  for (let v = 0; v < part.slotIndices.length; v++) {
    const x = part.positions[v * 3], y = part.positions[v * 3 + 1], z = part.positions[v * 3 + 2];
    const sx = (x + 32) / 16, sz = (z + 32) / 16;
    if (!Number.isInteger(sx) || !Number.isInteger(sz) || part.normals[v * 3 + 1] === 0) continue;
    assertAlmostEquals(y, field.heights[sz * 5 + sx], 1e-5);
  }
  assert(part.slots.includes("sun-yellow"));
  assert(part.slots.includes("felt-grass"), "lava is unknown: felt-grass");
});

Deno.test("step 2 has about a quarter of the surface triangles; output is deterministic", () => {
  const field = terrain(65);
  const full = dress(field).parts[0].indices.length;
  const coarse = dress(field, { step: 2 }).parts[0].indices.length;
  assert(coarse < full / 3, `${coarse} vs ${full}`);
  assertEquals(hashGeneratedMesh(dress(field)), hashGeneratedMesh(dress(field)));
  assertFrontFacing(dress(field, { step: 3, bevel: 0 }));
  assertFrontFacing(dress(field, { bevel: 1, skirt: 0.5 }));
});

Deno.test("source picks a terrain step; without terrain it is TAE7917", () => {
  const field = terrain(3);
  dress(field, { source: "hills" }, "hills");
  const missing = assertThrows(() => dress(field, { source: "other" }, "hills"));
  assert(isToyArtError(missing, "TAE7917"));
  const none = assertThrows(() => registry.run("terrainDressing", 1, {}, { critical: {} }));
  assert(isToyArtError(none, "TAE7917"));
  const offline = assertThrows(() => registry.run("terrainDressing", 1, {}, undefined));
  assert(isToyArtError(offline, "TAE7917"));
});
