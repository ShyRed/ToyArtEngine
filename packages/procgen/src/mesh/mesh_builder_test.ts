import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { MeshBuilder } from "./mesh_builder.ts";
import { validateMeshData } from "./mesh_data.ts";
import { outwardShare, quadMesh } from "./mesh_test_helpers.ts";

Deno.test("MeshBuilder builds tight arrays with default shade and sway", () => {
  const builder = new MeshBuilder({ family: "felt", slots: ["canopy"] });
  const up = { x: 0, y: 1, z: 0 };
  const a = builder.vertex({ x: 0, y: 0, z: 0 }, up, { x: 0, y: 0 }, 0);
  const b = builder.vertex({ x: 1, y: 0, z: 0 }, up, { x: 1, y: 0 }, builder.slot("canopy"), 0.8);
  const c = builder.vertex({ x: 0, y: 0, z: -1 }, up, { x: 0, y: 1 }, builder.slot("mint"), 1, 1);
  builder.triangle(a, b, c);
  const mesh = builder.build();
  validateMeshData(mesh);
  assertEquals(mesh.slots, ["canopy", "mint"]);
  assertEquals([...mesh.slotIndices], [0, 0, 1]);
  assertAlmostEquals(mesh.shade[0], 1);
  assertAlmostEquals(mesh.shade[1], 0.8);
  assertEquals([...mesh.sway], [0, 0, 1]);
  assertEquals(builder.vertexCount, 3);
  assertEquals(builder.triangleCount, 1);
});

Deno.test("MeshBuilder.slot refuses a 256th slot with TAE7910", () => {
  const builder = new MeshBuilder({ family: "clay" });
  for (let i = 0; i < 255; i++) builder.slot(`slot-${i}`);
  const error = assertThrows(() => builder.slot("one-more"));
  assert(isToyArtError(error) && error.code === "TAE7910");
});

Deno.test("append transforms, remaps slots and flips winding when mirrored", () => {
  const builder = new MeshBuilder({ family: "clay", slots: ["wood"] });
  builder.append(quadMesh("clay", "cream"), {
    position: { x: 2, y: 1, z: 0 },
    rotationY: Math.PI / 2,
    scale: 2,
  });
  builder.append(quadMesh("clay", "cream"), { scale: { x: 1, y: -1, z: 1 } });
  const mesh = builder.build();
  assertEquals(mesh.slots, ["wood", "cream"]);
  assertEquals(mesh.slotIndices[0], 1);
  assertAlmostEquals(mesh.positions[0], 2 + 1, 1e-6); // (-0.5, 0, 0.5)·2 yawed 90° → (1, 0, 1)
  assertAlmostEquals(mesh.positions[1], 1, 1e-6);
  assertAlmostEquals(mesh.normals[5 * 3 + 1], -1, 1e-6); // mirrored normal points down
  assertEquals(outwardShare(mesh), 1);
});
