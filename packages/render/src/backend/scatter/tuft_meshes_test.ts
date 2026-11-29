/**
 * Felt tufts (§9.4): one InstancedMesh per patch; instance count = density × scatterDensity × area
 * within 15 %; count and buffers change only on a Quality switch; headless data unchanged.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertStrictEquals } from "@std/assert";
import { qualitySettings } from "../../quality.ts";
import {
  recordingMaterials,
  renderableSimulation,
  scene,
  syncFrame,
  three,
} from "../particles/renderable_test_kit.ts";
import { TuftMeshes } from "./tuft_meshes.ts";
import { buildTuftCluster } from "./tuft_geometry.ts";
import { TUFT_PHASE_ATTRIBUTE, tuftSway } from "./tuft_vertex.ts";

function expectedCount(
  width: number,
  depth: number,
  density: number,
  scatterDensity: number,
): number {
  return width * depth * density * scatterDensity;
}

Deno.test("tufts: one InstancedMesh per patch, count = density × scatterDensity × area (±15 %)", () => {
  for (const level of ["low", "medium", "high"] as const) {
    const sim = renderableSimulation();
    const materials = recordingMaterials();
    const target = scene();
    const scatterDensity = qualitySettings(level).scatterDensity;
    const tufts = new TuftMeshes(three, sim.world, target, materials, scatterDensity);
    const patch = sim.world.spawn({
      transform: { position: { x: 2, y: 0, z: -1 } },
      feltTufts: { width: 8, depth: 6, density: 12, seed: 4 },
    });
    sim.world.spawn({ transform: {}, feltTufts: { width: 3, depth: 3, density: 12 } });
    assertEquals(tufts.size, 2);
    const mesh = tufts.meshOf(patch.id)!;
    assertEquals(target.children.length, 2, "one draw per patch");
    const expected = expectedCount(8, 6, 12, scatterDensity);
    assert(
      Math.abs(mesh.count - expected) <= 0.15 * expected,
      `${level}: ${mesh.count} instances, expected about ${expected}`,
    );
    assertEquals(materials.acquired[0].family, "felt");
    assertEquals(materials.acquired[0].colorRef, "felt-grass");
    tufts.sync(syncFrame(sim, 1, { x: 1, y: 0, z: 0 }));
    assertEquals([mesh.position.x, mesh.position.z], [1, -1]);
    tufts.dispose();
    assertEquals(materials.live, 0);
  }
});

Deno.test("tufts: buffers are sized for high; only a Quality switch changes count", () => {
  const sim = renderableSimulation();
  const low = qualitySettings("low").scatterDensity;
  const tufts = new TuftMeshes(three, sim.world, scene(), recordingMaterials(), low);
  const patch = sim.world.spawn({ transform: {}, feltTufts: { width: 8, depth: 6, density: 12 } });
  const mesh = tufts.meshOf(patch.id)!;
  const lowCount = mesh.count;
  const matrices = mesh.instanceMatrix;
  const capacity = matrices.count;
  assert(capacity >= 0.85 * expectedCount(8, 6, 12, 1), `sized for high: ${capacity}`);
  for (let frame = 0; frame < 10; frame++) {
    sim.step(1);
    tufts.sync(syncFrame(sim));
  }
  assertEquals(mesh.count, lowCount, "frames never change the count");
  tufts.setScatterDensity(1);
  assertStrictEquals(tufts.meshOf(patch.id), mesh, "same render object");
  assertStrictEquals(mesh.instanceMatrix, matrices, "same instance buffer");
  assert(mesh.count > 4 * lowCount, `high (${mesh.count}) is about 6× low (${lowCount})`);
  assert(mesh.count <= capacity);
  tufts.setScatterDensity(low);
  assertEquals(mesh.count, lowCount, "the same points again (seeded)");
  tufts.dispose();
});

Deno.test("tufts: deterministic instances with a sway phase each; a changed patch rebuilds", () => {
  const sim = renderableSimulation();
  const tufts = new TuftMeshes(three, sim.world, scene(), recordingMaterials(), 1);
  const a = sim.world.spawn({ transform: {}, feltTufts: { width: 2, depth: 2, seed: 9 } });
  const b = sim.world.spawn({ transform: {}, feltTufts: { width: 2, depth: 2, seed: 9 } });
  const meshA = tufts.meshOf(a.id)!;
  const meshB = tufts.meshOf(b.id)!;
  assertEquals([...meshA.instanceMatrix.array], [...meshB.instanceMatrix.array]);
  const phases = meshA.geometry.getAttribute(TUFT_PHASE_ATTRIBUTE).array;
  assert(phases[0] !== phases[1], "per-instance phase");
  a.feltTufts.density = 2;
  tufts.sync(syncFrame(sim));
  assert(tufts.meshOf(a.id) !== meshA, "rebuilt");
  const rebuilt = tufts.meshOf(a.id)!.count;
  assert(Math.abs(rebuilt - 8) <= 0.15 * 8, `density 2 on 2 × 2 m: ${rebuilt}`);
  tufts.dispose();
});

Deno.test("tuft cluster: five cones 8–15 cm on the patch surface; sway ±3° over 4 s", () => {
  const cluster = buildTuftCluster();
  let minY = Infinity;
  for (let i = 1; i < cluster.positions.length; i += 3) minY = Math.min(minY, cluster.positions[i]);
  assertEquals(minY, 0);
  assertAlmostEquals(cluster.height, 0.15, 1e-12);
  const amplitude = Math.sin((3 * Math.PI) / 180);
  assertAlmostEquals(tuftSway(1, 0), amplitude, 1e-12);
  assertAlmostEquals(tuftSway(5, 0), amplitude, 1e-12, "period 4 s");
  assertAlmostEquals(tuftSway(0, 0), 0, 1e-12);
});

Deno.test("tufts: the cluster carries toyBindPosition (its local position) for the felt solid material", () => {
  const sim = renderableSimulation();
  const materials = recordingMaterials();
  const tufts = new TuftMeshes(three, sim.world, scene(), materials, 1);
  const patch = sim.world.spawn({ transform: {}, feltTufts: { width: 2, depth: 2, density: 4 } });
  const geometry = tufts.meshOf(patch.id)!.geometry as unknown as {
    attributes: Record<string, { array: ArrayLike<number>; itemSize: number } | undefined>;
  };
  assertEquals(materials.acquired[0].kind, "solid", "the fallback material reads toyBindPosition");
  const bind = geometry.attributes.toyBindPosition;
  assert(bind !== undefined, "toyBindPosition is present");
  assertEquals(bind.itemSize, 3);
  assertEquals(Array.from(bind.array), Array.from(geometry.attributes.position!.array));
  tufts.dispose();
});
