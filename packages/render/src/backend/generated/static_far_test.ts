/**
 * Static Batches far from the World origin (M13 §6.3, REN-07, QA-18): items are merged relative to
 * their Chunk's corner, so merged vertices stay within 64 m and keep sub-millimetre precision at
 * 20 km and 1,000 km; each Chunk draw sits at corner − Floating Origin (float64), so a Recenter
 * moves it by exactly old − new. Since M23 (§4.1, §4.5) the same holds for the Owner Batches
 * (instances relative to their 64 m cell's corner) and for Impostor cards (render-space centres,
 * rewritten every Frame).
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
import { generatedBench } from "./generated_test_kit.ts";
import { qualitySettings } from "../../quality.ts";
import { ImpostorRenderer } from "../impostors/impostor_renderer.ts";
import { atlasSize } from "../impostors/impostor_atlas.ts";
import { encodeImpostorEntry, ImpostorAtlasStore } from "../impostors/impostor_cache.ts";
import type { GenerationCache } from "@toyart/procgen";
import type { Any } from "../grass/grass_material.ts";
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

Deno.test("Owner Batches and Impostor cards 1,000 km out sit relative to the origin and move by old − new", async () => {
  const settings = qualitySettings("high");
  const edge = atlasSize(settings.impostorViewSize);
  const bytes = encodeImpostorEntry({
    viewSize: settings.impostorViewSize,
    offset: { x: 0, y: 2, z: 0 },
    radius: 2,
    pixels: new Uint8Array(edge * edge * 4),
  });
  const cache = { get: () => Promise.resolve(bytes), put: () => Promise.resolve() };
  const bench = generatedBench("high");
  const world = bench.sim.world;
  const impostors = new ImpostorRenderer(three, null, bench.scene, world, {
    settings,
    backend: "webgl2",
    store: new ImpostorAtlasStore(Promise.resolve(cache as unknown as GenerationCache)),
    owners: bench.content.drawables.owners,
  });
  impostors.start();
  const at = { x: 1_000_000.25, y: 1, z: 3 };
  world.spawn({ transform: { position: at }, recipe: { recipe: "tree.layered-oak", seed: 1 } });
  await bench.settle();
  await impostors.loadCached();
  const origin = world.resource("floatingOrigin").position as { x: number; y: number; z: number };
  const batchMesh = () =>
    bench.scene.children.find((child) => child.name.startsWith("generated:owners:"))! as Any;
  const cardCentre = () => {
    const cards = bench.scene.children.find((child) => child.name === "toyart:impostorCards")!;
    return (cards as Any).geometry.getAttribute("impostorCentre").array[0] as number;
  };
  for (const position of [{ x: 998_400, y: 0, z: 0 }, { x: 999_424, y: 0, z: 0 }]) {
    origin.x = position.x;
    bench.content.sync(origin);
    impostors.frame({ x: at.x - origin.x, y: 2, z: 900 }); // far: the card draws
    const mesh = batchMesh();
    assertEquals(mesh.position.x, Math.floor(at.x / 64) * 64 - origin.x, "cell corner − origin");
    const local = mesh.instanceMatrix.array[12] as number;
    assert(local >= 0 && local < 64, "the instance is relative to its cell's corner");
    assertAlmostEquals(mesh.position.x + local, at.x - origin.x, 1e-3);
    assertAlmostEquals(cardCentre(), at.x - origin.x, 1e-3, "the card at the owner − origin");
  }
  impostors.dispose();
  bench.content.dispose();
});
