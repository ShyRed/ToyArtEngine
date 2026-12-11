/**
 * M22 §10: the Generation Cache has a `thumbnail` namespace (editor thumbnails), separate from the
 * M21 namespaces, and the IndexedDB store creates one object store per namespace.
 */

import { assertEquals } from "@std/assert";
import { GENERATION_CACHE_NAMESPACES } from "./cache_namespaces.ts";
import { GENERATION_CACHE_DATABASE_VERSION } from "./indexed_db_store.ts";
import { createMemoryGenerationCache, createMemoryGenerationCacheStore } from "./memory_cache.ts";

Deno.test("the thumbnail namespace stores PNG bytes apart from the other namespaces", async () => {
  assertEquals(GENERATION_CACHE_NAMESPACES, [
    "bake",
    "impostor",
    "figure",
    "job",
    "portrait",
    "thumbnail",
  ]);
  assertEquals(GENERATION_CACHE_DATABASE_VERSION, 3, "a new store needs a database upgrade");
  const store = createMemoryGenerationCacheStore();
  const cache = await createMemoryGenerationCache({ engineVersion: "0.1.0" }, store);
  await cache.put("thumbnail", "mesh:abc:1", new Uint8Array([137, 80, 78, 71]));
  assertEquals(await cache.get("thumbnail", "mesh:abc:1"), new Uint8Array([137, 80, 78, 71]));
  assertEquals(await cache.get("bake", "mesh:abc:1"), null);
  assertEquals(store.keys("thumbnail").length, 1);
});
