import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { validateMeshData } from "./mesh_data.ts";
import {
  boundsOf,
  generatedMesh,
  groupByFamily,
  mergeMeshes,
  mirrorMesh,
  setSlot,
  transformMesh,
  unionConvex,
} from "./mesh_ops.ts";
import { outwardShare, quadMesh } from "./mesh_test_helpers.ts";
import { roundedBox } from "./primitives/rounded_box.ts";

const box = (x: number) =>
  transformMesh(
    roundedBox({ slot: "cream", family: "clay", size: { x: 1, y: 1, z: 1 }, radius: 0.1 }),
    { position: { x, y: 0, z: 0 } },
  );

Deno.test("transformMesh moves, scales and keeps unit normals", () => {
  const moved = transformMesh(quadMesh(), {
    position: { x: 1, y: 2, z: 3 },
    scale: { x: 2, y: 3, z: 1 },
  });
  validateMeshData(moved);
  const bounds = boundsOf([moved]);
  assertAlmostEquals(bounds.min.x, 0);
  assertAlmostEquals(bounds.max.x, 2);
  assertAlmostEquals(bounds.min.y, 2);
});

Deno.test("mergeMeshes unions slots and refuses mixed families", () => {
  const merged = mergeMeshes([quadMesh("clay", "cream"), quadMesh("clay", "wood")], [
    undefined,
    { position: { x: 2, y: 0, z: 0 } },
  ]);
  assertEquals(merged.slots, ["cream", "wood"]);
  assertEquals(merged.indices.length, 12);
  assertEquals([...merged.indices.slice(6)], [4, 5, 6, 4, 6, 7]);
  const error = assertThrows(() => mergeMeshes([quadMesh("clay"), quadMesh("wood")]));
  assert(isToyArtError(error) && error.code === "TAE7910");
});

Deno.test("mirrorMesh mirrors positions and keeps triangles facing out", () => {
  const cube = box(2);
  const mirrored = mirrorMesh(cube, "x");
  assertAlmostEquals(boundsOf([mirrored]).max.x, -1.5);
  assertEquals(outwardShare(mirrored), 1);
});

Deno.test("setSlot recolors every vertex", () => {
  const recolored = setSlot(mergeMeshes([quadMesh("clay", "a"), quadMesh("clay", "b")]), "mint");
  assertEquals(recolored.slots, ["mint"]);
  assert(recolored.slotIndices.every((slot) => slot === 0));
});

Deno.test("groupByFamily merges per family and refuses more than four", () => {
  const groups = groupByFamily([quadMesh("clay"), quadMesh("wood"), quadMesh("clay")]);
  assertEquals(groups.map((part) => part.family), ["clay", "wood"]);
  assertEquals(groups[0].indices.length, 12);
  const error = assertThrows(() =>
    groupByFamily(["a", "b", "c", "d", "e"].map((f) => quadMesh(f)))
  );
  assert(isToyArtError(error) && error.code === "TAE7910");
});

Deno.test("unionConvex drops triangles hidden inside another convex part", () => {
  const big = roundedBox({ slot: "cream", family: "clay", size: { x: 2, y: 2, z: 2 }, radius: 0 });
  const small = roundedBox({
    slot: "cream",
    family: "clay",
    size: { x: 1, y: 1, z: 1 },
    radius: 0,
  });
  const inside = transformMesh(small, { position: { x: 0, y: 0.5, z: 0 } });
  const union = unionConvex([big, inside]);
  assertEquals(union.indices.length / 3, 12);
  const overlapping = transformMesh(small, { position: { x: 1, y: 0.5, z: 0 } });
  const partial = unionConvex([big, overlapping]);
  assert(partial.indices.length / 3 < 24 && partial.indices.length / 3 > 12);
});

Deno.test("generatedMesh groups parts and computes bounds", () => {
  const mesh = generatedMesh([
    quadMesh("clay"),
    transformMesh(quadMesh("clay"), { position: { x: 0, y: 1, z: 0 } }),
  ]);
  assertEquals(mesh.parts.length, 1);
  assertAlmostEquals(mesh.bounds.max.y, 1);
});
