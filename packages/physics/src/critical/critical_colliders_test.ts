/**
 * Critical Data collider builders (M12 contract §13.2): the heightfield matches `terrainHeightAt`
 * under a ray at every 7th sample (orientation: z rows, x columns, centred on the Entity), proxies
 * keep their sizes and rest on the ground, and wall cells merge into row runs.
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import {
  LAYOUT_CELL,
  type LayoutGrid,
  type SpawnData,
  type TerrainField,
  terrainHeightAt,
} from "@toyart/core";
import { physicsTestRapierSimulation } from "../testing/physics_test_plugin.ts";
import { heightfieldFromTerrain, proxyCollider, wallBoxes } from "./critical_colliders.ts";

/** A 65 × 65 terrain that slopes differently along x and z, plus a bump, so a swap shows. */
function sampleTerrain(samples = 65): TerrainField {
  const heights = new Float32Array(samples * samples);
  for (let z = 0; z < samples; z++) {
    for (let x = 0; x < samples; x++) {
      heights[z * samples + x] = 0.05 * x - 0.11 * z + Math.sin(x * 0.4) * Math.cos(z * 0.3);
    }
  }
  return {
    samples,
    heights,
    materials: new Uint8Array(samples * samples),
    materialNames: ["grass"],
  };
}

Deno.test("a ray at every 7th sample hits the heightfield at terrainHeightAt within 1 mm", async () => {
  const terrain = sampleTerrain();
  const simulation = await physicsTestRapierSimulation();
  try {
    const chunkX = 1;
    const chunkZ = -1;
    const centre = { x: 64 * chunkX + 32, y: 0, z: 64 * chunkZ + 32 };
    simulation.world.spawn(
      { transform: { position: centre }, collider: heightfieldFromTerrain(terrain) } as SpawnData,
    );
    const physics = simulation.world.resource("physics");
    physics.settle();
    const spacing = 64 / (terrain.samples - 1);
    let checked = 0;
    for (let z = 0; z < terrain.samples; z += 7) {
      for (let x = 0; x < terrain.samples; x += 7) {
        const localX = x * spacing;
        const localZ = z * spacing;
        const hit = physics.raycast(
          { x: 64 * chunkX + localX, y: 100, z: 64 * chunkZ + localZ },
          { x: 0, y: -1, z: 0 },
          200,
        );
        const expected = terrainHeightAt(terrain, localX, localZ);
        assertAlmostEquals(hit!.point.y, expected, 1e-3, `sample (${x}, ${z})`);
        checked++;
      }
    }
    assertEquals(checked, 100);
  } finally {
    simulation.dispose();
  }
});

Deno.test("heightfieldFromTerrain keeps rows = columns = samples, size 64 × 1 × 64, and strides", () => {
  const terrain = sampleTerrain(9);
  const full = heightfieldFromTerrain(terrain);
  if (full.shape.kind !== "heightfield") throw new Error("not a heightfield");
  assertEquals([full.shape.rows, full.shape.columns], [9, 9]);
  assertEquals(full.shape.size, { x: 64, y: 1, z: 64 });
  assertEquals(full.shape.heights.length, 81);
  const strided = heightfieldFromTerrain(terrain, { stride: 2 });
  if (strided.shape.kind !== "heightfield") throw new Error("not a heightfield");
  assertEquals(strided.shape.rows, 5);
  assertEquals(strided.shape.heights[5], terrain.heights[2 * 9], "row 1 is source row 2");
  const fallback = heightfieldFromTerrain(terrain, { stride: 3 });
  if (fallback.shape.kind !== "heightfield") throw new Error("not a heightfield");
  assertEquals(fallback.shape.rows, 9, "a stride that does not divide 8 falls back to 1");
});

Deno.test("proxyCollider keeps full sizes, lifts the shape onto the ground and skips none", () => {
  assertEquals(proxyCollider({ kind: "none" }), null);
  const box = proxyCollider({ kind: "box", size: { x: 0.8, y: 0.6, z: 0.5 } })!;
  assertEquals(box.shape, { kind: "box", size: { x: 0.8, y: 0.6, z: 0.5 } });
  assertAlmostEquals(box.offset.position.y, 0.3);
  const sphere = proxyCollider({ kind: "sphere", radius: 0.5 })!;
  assertEquals(sphere.shape, { kind: "sphere", radius: 0.5 });
  assertAlmostEquals(sphere.offset.position.y, 0.5);
  const capsule = proxyCollider({ kind: "capsule", radius: 0.35, height: 3 })!;
  assertEquals(capsule.shape, { kind: "capsule", radius: 0.35, height: 3 });
  assertAlmostEquals(capsule.offset.position.y, 1.5);
});

Deno.test("wallBoxes merges wall cells along x per row with full cell footprints", () => {
  const W = LAYOUT_CELL.wall;
  const F = LAYOUT_CELL.floor;
  const layout: LayoutGrid = {
    cellSize: 2,
    columns: 4,
    rows: 2,
    origin: { x: 10, z: 20 },
    floorY: 1,
    wallHeight: 2.5,
    // row 0: W W F W; row 1: F F F F
    cells: new Uint8Array([W, W, F, W, F, F, F, F]),
    rooms: [],
    floorKit: "kit.stone-path",
    wallKit: "kit.hedge",
  };
  assertEquals(wallBoxes(layout), [
    { center: { x: 12, y: 2.25, z: 21 }, size: { x: 4, y: 2.5, z: 2 } },
    { center: { x: 17, y: 2.25, z: 21 }, size: { x: 2, y: 2.5, z: 2 } },
  ]);
});
