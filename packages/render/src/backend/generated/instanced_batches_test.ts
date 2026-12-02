/**
 * Instanced batches (§11.3, §11.4): rank order and density counts, instance matrices from the
 * 5-float transforms, per-instance attributes, and a density change that only sets `count`.
 *
 * @module
 */

import {
  assert,
  assertAlmostEquals,
  assertEquals,
  assertStrictEquals,
  assertThrows,
} from "@std/assert";
import { createSimulation } from "@toyart/core";
import { generatedMesh, roundedBox } from "@toyart/procgen/generators";
import { createStylePlugin } from "@toyart/style";
import { ColorResolver } from "../color_resolver.ts";
import { three } from "../particles/renderable_test_kit.ts";
import {
  INSTANCED_OMITTED_ATTRIBUTES,
  MAX_SHARED_BUILD_VERTEX_BUFFERS,
} from "./generated_geometry.ts";
import { GeneratedMeshCache } from "./generated_mesh_cache.ts";
import { InstancedBatches } from "./instanced_batches.ts";
import {
  composeMatrix,
  densityCount,
  instanceArrays,
  multiplyMatrices,
  upperBound,
} from "./instance_data.ts";
import { recordingGeneratedMaterials } from "./generated_test_kit.ts";

Deno.test("density: upperBound over sorted ranks; only thinned batches thin", () => {
  const ranks = Float32Array.of(0.05, 0.2, 0.3, 0.55, 0.61, 0.9);
  assertEquals(upperBound(ranks, 0.25), 2);
  assertEquals(upperBound(ranks, 0.6), 4);
  assertEquals(upperBound(ranks, 1), 6);
  assertEquals(upperBound(new Float32Array(0), 0.5), 0);
  assertEquals(densityCount(ranks, 0.25, true), 2);
  assertEquals(densityCount(ranks, 0.25, false), 6, "single Recipes and Kit Grids ignore density");
});

Deno.test("instance data: yaw about +Y, uniform scale, translation; tints, phases, origins", () => {
  const data = instanceArrays(
    Float32Array.of(1, 2, 3, Math.PI / 2, 2),
    Float32Array.of(0.05, 12),
    Float32Array.of(0.4),
  );
  const m = data.matrices;
  // +X turns to −Z under a 90° yaw (three.js makeRotationY), scaled by 2.
  assertAlmostEquals(m[0], 0, 1e-6);
  assertAlmostEquals(m[2], -2, 1e-6);
  assertAlmostEquals(m[8], 2, 1e-6);
  assertEquals([m[5], m[12], m[13], m[14]], [2, 1, 2, 3]);
  assertEquals([...data.origins], [1, 2, 3]);
  assertAlmostEquals(data.tints[1], 12, 1e-6);
  assertAlmostEquals(data.phases[0], 0.4, 1e-6);
  const owner = new Float64Array(16);
  composeMatrix({ x: 10, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }, { x: 1, y: 1, z: 1 }, owner);
  const world = new Float32Array(16);
  multiplyMatrices(owner, 0, m, 0, world, 0);
  assertEquals([world[12], world[13], world[14]], [11, 2, 3]);
});

Deno.test("instanced batches: one InstancedMesh per part; density sets count only", () => {
  const sim = createSimulation({ plugins: [createStylePlugin({ style: "diorama" })] });
  const style = sim.world.resource("style");
  const framePalette = Float64Array.from(style.paletteVector.values);
  const cache = new GeneratedMeshCache(three, new ColorResolver(), () => ({ style, framePalette }));
  const materials = recordingGeneratedMaterials();
  const scene = new three.Scene();
  const batches = new InstancedBatches(three, sim.world, scene, materials, cache, 1);
  const mesh = generatedMesh([
    roundedBox({ slot: "cream", family: "felt", size: { x: 1, y: 1, z: 1 } }),
  ], []);
  const count = 10;
  const transforms = new Float32Array(count * 5);
  const ranks = new Float32Array(count);
  for (let index = 0; index < count; index++) {
    transforms[index * 5] = index;
    transforms[index * 5 + 4] = 1;
    ranks[index] = (index + 0.5) / count;
  }
  const owner = sim.world.spawn({ transform: {} });
  const entry = cache.acquire("bush", mesh);
  cache.advanceColors(entry, 1e9);
  batches.show(owner, [{
    entry,
    placement: { meshKey: "bush", mesh, transforms, tints: null, ranks, thins: true, fades: true },
  }]);
  const [drawn] = batches.meshesOf(owner.id);
  assertEquals(scene.children.length, 1);
  assertEquals(drawn.count, 10);
  assertEquals(materials.acquired, ["felt:instanced"]);
  // three.js shares one build between instanced meshes only while the geometry's attributes plus
  // the instance matrix fit in 8 vertex buffers; otherwise every batch compiles its own programs.
  const attributeNames = Object.keys(
    (drawn.geometry as unknown as { attributes: Record<string, unknown> }).attributes,
  );
  assert(
    attributeNames.length + 1 <= MAX_SHARED_BUILD_VERTEX_BUFFERS,
    `instanced draw attributes: ${attributeNames.join(", ")}`,
  );
  for (const omitted of INSTANCED_OMITTED_ATTRIBUTES) {
    assertEquals(attributeNames.includes(omitted), false, omitted);
  }
  const matrix = drawn.instanceMatrix;
  batches.setDecorDensity(0.25);
  assertEquals(drawn.count, 2, "ranks 0.05 and 0.15 are below 0.25");
  assertStrictEquals(drawn.instanceMatrix, matrix, "no new buffers");
  const out = { batches: 0, instances: 0, visibleInstances: 0 };
  batches.writeCounts(out);
  assertEquals(out, { batches: 1, instances: 10, visibleInstances: drawn.count });
  batches.sync({ x: 1, y: 0, z: 0 });
  assertEquals(drawn.position.x, -1, "owner transform minus the Floating Origin");
  batches.remove(owner.id);
  assertEquals([scene.children.length, materials.live, cache.size], [0, 0, 0]);
});

Deno.test("instanced batches: the bounding sphere covers every instance after a density raise", () => {
  const sim = createSimulation({ plugins: [createStylePlugin({ style: "diorama" })] });
  const style = sim.world.resource("style");
  const framePalette = Float64Array.from(style.paletteVector.values);
  const cache = new GeneratedMeshCache(three, new ColorResolver(), () => ({ style, framePalette }));
  const batches = new InstancedBatches(
    three,
    sim.world,
    new three.Scene(),
    recordingGeneratedMaterials(),
    cache,
    0.25,
  );
  const mesh = generatedMesh([
    roundedBox({ slot: "cream", family: "felt", size: { x: 1, y: 1, z: 1 } }),
  ], []);
  const count = 8;
  const transforms = new Float32Array(count * 5);
  const ranks = new Float32Array(count);
  for (let index = 0; index < count; index++) {
    transforms[index * 5] = index * 10; // the low-rank instances sit near the origin
    transforms[index * 5 + 4] = 1;
    ranks[index] = (index + 0.5) / count;
  }
  const owner = sim.world.spawn({ transform: {} });
  const entry = cache.acquire("row", mesh);
  cache.advanceColors(entry, 1e9);
  batches.show(owner, [{
    entry,
    placement: { meshKey: "row", mesh, transforms, tints: null, ranks, thins: true, fades: true },
  }]);
  const [drawn] = batches.meshesOf(owner.id);
  assertEquals(drawn.count, 2, "density 0.25");
  batches.setDecorDensity(1);
  assertEquals(drawn.count, count);
  const sphere = (drawn as unknown as {
    boundingSphere: { center: { x: number; y: number; z: number }; radius: number };
  }).boundingSphere;
  for (let index = 0; index < count; index++) {
    const dx = index * 10 - sphere.center.x;
    const dy = sphere.center.y;
    const dz = sphere.center.z;
    assert(Math.hypot(dx, dy, dz) <= sphere.radius + 1e-6, `instance ${index} inside`);
  }
  batches.dispose();
});

Deno.test("instanced batches: a footprint scale widens X and Z only", () => {
  const data = instanceArrays(
    Float32Array.of(0, 0, 0, 0, 1),
    null,
    Float32Array.of(0),
    1.5,
  );
  assertEquals([data.matrices[0], data.matrices[5], data.matrices[10]], [1.5, 1, 1.5]);
});

Deno.test("mesh cache: one key never serves two different meshes", () => {
  const sim = createSimulation({ plugins: [createStylePlugin({ style: "diorama" })] });
  const style = sim.world.resource("style");
  const framePalette = Float64Array.from(style.paletteVector.values);
  const cache = new GeneratedMeshCache(three, new ColorResolver(), () => ({ style, framePalette }));
  const box = (size: number) =>
    generatedMesh([
      roundedBox({ slot: "cream", family: "clay", size: { x: size, y: size, z: size } }),
    ], []);
  const first = box(1);
  const entry = cache.acquire("same", first);
  assertStrictEquals(cache.acquire("same", first), entry, "the same mesh shares the entry");
  assertThrows(() => cache.acquire("same", box(2)), Error, "must identify its content");
});
