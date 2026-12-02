import { assertAlmostEquals, assertEquals } from "@std/assert";
import { validateMeshData } from "./mesh_data.ts";
import { boundsOf, generatedMesh } from "./mesh_ops.ts";
import { outwardShare, quadMesh } from "./mesh_test_helpers.ts";
import { roundedBox } from "./primitives/rounded_box.ts";
import { mergeStaticItems } from "./static_merge.ts";

/** Column-major translation and scale. */
function matrix(tx: number, ty: number, tz: number, sx = 1, sy = 1, sz = 1): Float32Array {
  return new Float32Array([sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0, tx, ty, tz, 1]);
}

Deno.test("mergeStaticItems merges one part per family, sorted by family", () => {
  const house = generatedMesh([quadMesh("wood"), quadMesh("clay")]);
  const rock = generatedMesh([quadMesh("clay", "pebble-blue-gray")]);
  const parts = mergeStaticItems([
    { mesh: house, matrix: matrix(10, 0, 0) },
    { mesh: rock, matrix: matrix(0, 0, -5, 2, 2, 2) },
  ]);
  assertEquals(parts.map((part) => part.family), ["clay", "wood"]);
  for (const part of parts) validateMeshData(part);
  assertEquals(parts[0].slots, ["cream", "pebble-blue-gray"]);
  assertEquals(parts[0].indices.length, 12);
  const clayBounds = boundsOf([parts[0]]);
  assertAlmostEquals(clayBounds.max.x, 10.5);
  assertAlmostEquals(clayBounds.min.z, -6);
  assertEquals(mergeStaticItems([]), []);
});

Deno.test("mergeStaticItems transforms normals and flips mirrored winding", () => {
  const box = generatedMesh([
    roundedBox({ slot: "cream", family: "clay", size: { x: 1, y: 1, z: 1 }, radius: 0.1 }),
  ]);
  const rotated = new Float32Array([0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const [part] = mergeStaticItems([
    { mesh: box, matrix: rotated },
    { mesh: box, matrix: matrix(3, 0, 0, -1, 2, 1) },
  ]);
  validateMeshData(part);
  assertEquals(outwardShare(part), 1);
});
