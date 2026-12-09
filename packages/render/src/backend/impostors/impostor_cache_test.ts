/**
 * Impostor atlases in the Generation Cache (REN-39; M21 §11.3, §13): keys follow every part of a
 * look, entries round-trip through the in-memory cache, stale entries are refused. Uploaded
 * atlases sampling like baked ones is checked on a GPU (`impostor_gpu_test.ts`).
 *
 * @module
 */

import { assert, assertEquals, assertNotEquals } from "@std/assert";
import { createMemoryGenerationCache } from "@toyart/procgen";
import { atlasSize } from "./impostor_atlas.ts";
import {
  decodeImpostorEntry,
  encodeImpostorEntry,
  ImpostorAtlasStore,
  impostorCacheKey,
  type ImpostorCacheKeyParts,
} from "./impostor_cache.ts";
import { speciesRecipeName } from "./impostor_readback.ts";

const PARTS: ImpostorCacheKeyParts = {
  species: "look-pine#3",
  recipe: { generator: "plant", generatorVersion: 2, impostor: true },
  viewSize: 32,
  backend: "webgpu",
  light: { direction: { x: -0.3, y: -1, z: -0.2 }, color: 0xffffff, intensity: 2, ambient: 1 },
  style: [0.25, 0.5, 0.75],
};

function entryOf(viewSize: number, fill: number) {
  const edge = atlasSize(viewSize);
  return {
    viewSize,
    offset: { x: 0.25, y: 1.5, z: -0.5 },
    radius: 1.75,
    pixels: new Uint8Array(edge * edge * 4).fill(fill),
  };
}

Deno.test("impostorCacheKey changes with every part of the look, not with float noise", () => {
  const key = impostorCacheKey(PARTS);
  const changed: Partial<ImpostorCacheKeyParts>[] = [
    { species: "look-pine#4" },
    { recipe: { generator: "plant", generatorVersion: 3, impostor: true } },
    { viewSize: 64 },
    { backend: "webgl2" },
    { light: { ...PARTS.light, direction: { x: 0.3, y: -1, z: -0.2 } } },
    { light: { ...PARTS.light, color: 0xffeedd } },
    { light: { ...PARTS.light, intensity: 3 } },
    { style: [0.25, 0.5, 0.7] },
  ];
  for (const change of changed) {
    assertNotEquals(impostorCacheKey({ ...PARTS, ...change }), key, JSON.stringify(change));
  }
  const scaled = { x: -0.6, y: -2, z: -0.4 };
  assertEquals(
    impostorCacheKey({ ...PARTS, light: { ...PARTS.light, direction: scaled } }),
    key,
    "the light direction's length does not matter",
  );
  assertEquals(impostorCacheKey({ ...PARTS, style: [0.25 + 1e-9, 0.5, 0.75] }), key);
});

Deno.test("an entry round-trips; another view size or a short buffer is refused", () => {
  const entry = entryOf(4, 7);
  const bytes = encodeImpostorEntry(entry);
  const decoded = decodeImpostorEntry(bytes, 4);
  assert(decoded !== null);
  assertEquals(decoded.offset, entry.offset);
  assertEquals(decoded.radius, entry.radius);
  assertEquals(decoded.pixels, entry.pixels);
  assertEquals(decodeImpostorEntry(bytes, 8), null);
  assertEquals(decodeImpostorEntry(bytes.subarray(0, bytes.length - 4), 4), null);
});

Deno.test("the atlas store saves and loads through the memory Generation Cache", async () => {
  const cache = await createMemoryGenerationCache();
  const store = new ImpostorAtlasStore(Promise.resolve(cache));
  const key = impostorCacheKey(PARTS);
  assertEquals(await store.load(key, 4), null, "a cold cache misses");
  await store.save(key, entryOf(4, 9));
  const loaded = await store.load(key, 4);
  assert(loaded !== null, "a warm cache hits");
  assertEquals(loaded.pixels[0], 9);
  assertEquals(loaded.radius, 1.75);
  assertEquals(await store.load(key, 8), null, "an entry of another view size is not used");
  assertEquals(cache.stats.hits, 2);
  assertEquals(cache.stats.misses, 1);
  assertEquals(await store.load(impostorCacheKey({ ...PARTS, viewSize: 64 }), 4), null);
});

Deno.test("a failing cache loads nothing and saves nothing, without throwing", async () => {
  const store = new ImpostorAtlasStore(Promise.reject(new Error("blocked")));
  assertEquals(await store.load("k", 4), null);
  await store.save("k", entryOf(4, 1));
});

Deno.test("speciesRecipeName strips the variant seed", () => {
  assertEquals(speciesRecipeName("look-pine#3"), "look-pine");
  assertEquals(speciesRecipeName("a#b#12"), "a#b");
});
