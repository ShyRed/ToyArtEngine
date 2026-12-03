/**
 * Static Batches far from the World origin (M13 §6.3, REN-07, QA-18): items are merged relative to
 * their Chunk's corner, so merged vertices stay within 64 m and keep sub-millimetre precision at
 * 20 km and 1,000 km; each Chunk draw sits at corner − Floating Origin (float64), so a Recenter
 * moves it by exactly old − new.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createSimulation, type Vec3 } from "@toyart/core";
import type { GeneratedMesh, GenerationPool, GenerationResult } from "@toyart/procgen";
import { generatedMesh, mergeStaticItems, roundedBox } from "@toyart/procgen/generators";
import { createStylePlugin } from "@toyart/style";
import { ColorResolver } from "../color_resolver.ts";
import { three } from "../particles/renderable_test_kit.ts";
import { ApplyQueue } from "./apply_queue.ts";
import { GeneratedMeshCache } from "./generated_mesh_cache.ts";
import { recordingGeneratedMaterials } from "./generated_test_kit.ts";
import { composeMatrix } from "./instance_data.ts";
import { STATIC_CHUNK_SIZE_M, staticChunkCorner, staticItemOf } from "./static_batch_plan.ts";
import { StaticChunks } from "./static_chunks.ts";

const BOX: GeneratedMesh = generatedMesh([
  roundedBox({ slot: "cream", family: "felt", size: { x: 0.3, y: 0.2, z: 0.1 } }),
], []);

/** The World matrix of a placement at `at`, turned 0.7 rad about +Y. */
function worldMatrix(at: Vec3): Float64Array {
  const matrix = new Float64Array(16);
  const half = 0.35;
  composeMatrix(
    at,
    { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) },
    { x: 1, y: 1, z: 1 },
    matrix,
  );
  return matrix;
}

/** Largest distance between the merged vertices (+ corner, float64) and the exact World ones. */
function mergeError(at: Vec3): number {
  const world = worldMatrix(at);
  const item = staticItemOf(BOX, world);
  const corner = { x: 0, z: 0 };
  staticChunkCorner(item.chunk, corner);
  const merged = mergeStaticItems([item])[0].positions;
  const source = BOX.parts[0].positions;
  let worst = 0;
  for (let i = 0; i < source.length; i += 3) {
    const [x, y, z] = [source[i], source[i + 1], source[i + 2]];
    const exactX = world[0] * x + world[4] * y + world[8] * z + world[12];
    const exactY = world[1] * x + world[5] * y + world[9] * z + world[13];
    const exactZ = world[2] * x + world[6] * y + world[10] * z + world[14];
    worst = Math.max(
      worst,
      Math.abs(merged[i] + corner.x - exactX),
      Math.abs(merged[i + 1] - exactY),
      Math.abs(merged[i + 2] + corner.z - exactZ),
    );
  }
  return worst;
}

Deno.test("static items: merged vertices stay within 1 mm at 20 km and 1,000 km", () => {
  for (const far of [20_000, 1_000_000, -1_000_000]) {
    const at = { x: far + 0.123_4, y: 2.5, z: far + 0.456_7 };
    const item = staticItemOf(BOX, worldMatrix(at));
    assert(Math.abs(item.matrix[12]) < STATIC_CHUNK_SIZE_M, "translation relative to the corner");
    assert(Math.abs(item.matrix[14]) < STATIC_CHUNK_SIZE_M);
    const error = mergeError(at);
    assert(error < 1e-3, `vertex error ${error} m at ${far} m`);
  }
});

Deno.test("static items: the Chunk comes from the float64 translation", () => {
  const item = staticItemOf(BOX, worldMatrix({ x: 1_000_000 - 1e-4, y: 0, z: -0.01 }));
  assertEquals(item.chunk, "15624,-1");
  assertAlmostEquals(item.matrix[12], STATIC_CHUNK_SIZE_M - 1e-4, 1e-5);
});

Deno.test("static Chunk draws sit at corner − origin and move by old − new on a Recenter", async () => {
  const sim = createSimulation({ plugins: [createStylePlugin({ style: "diorama" })] });
  const style = sim.world.resource("style");
  const framePalette = Float64Array.from(style.paletteVector.values);
  const cache = new GeneratedMeshCache(three, new ColorResolver(), () => ({ style, framePalette }));
  const queue = new ApplyQueue({ now: () => 0, budgetMs: 1e9 });
  const scene = new three.Scene();
  const pool = {
    run: (job: { kind: "merge"; items: Parameters<typeof mergeStaticItems>[0] }) =>
      Promise.resolve({ kind: "merge", parts: mergeStaticItems(job.items) } as GenerationResult),
    cancelGroup: () => {},
  } as unknown as GenerationPool;
  const chunks = new StaticChunks({
    three,
    scene,
    materials: recordingGeneratedMaterials(),
    cache,
    queue,
    pool: () => pool,
  });
  const before = { x: 998_400, y: 0, z: 0 };
  const after = { x: 999_424, y: 0, z: 0 };
  chunks.place(before);
  const item = staticItemOf(BOX, worldMatrix({ x: 1_000_000.25, y: 1, z: 3 }));
  chunks.rebuild(item.chunk, [item]);
  await Promise.resolve();
  await Promise.resolve();
  for (let i = 0; i < 10 && chunks.draws === 0; i++) queue.run();
  assertEquals(chunks.draws, 1);
  const mesh = scene.children.find((child) => child.name.startsWith("generated:static:"))!;
  const corner = { x: 0, z: 0 };
  staticChunkCorner(item.chunk, corner);
  assertEquals(mesh.position.x, corner.x - before.x, "placed at corner − origin on landing");
  assertEquals(mesh.position.z, corner.z - before.z);
  const x = mesh.position.x;
  chunks.place(after);
  assertEquals(mesh.position.x - x, before.x - after.x, "a Recenter moves it by old − new");
  assert(Math.abs(mesh.position.x) < 2_000, "render space stays small");
  chunks.dispose();
});
