/**
 * `EditorHost.thumbnailCache` (M22 §10) over the Generation Cache: a PNG put once comes back as an
 * `image/png` Blob after a "reload" (a new cache over the same store), stored in the `thumbnail`
 * namespace, so a counting renderer renders each thumbnail once; an unknown key is undefined.
 */

import { assertEquals } from "@std/assert";
import { createMemoryGenerationCache, type GenerationCache } from "@toyart/procgen";
import { createMemoryGenerationCacheStore } from "../../../procgen/src/cache/memory_cache.ts";
import { createEditorThumbnailCache } from "./editor_thumbnail_cache.ts";

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);

/** What the asset grid does: a cached thumbnail, else render and store it. */
async function thumbnail(
  cache: ReturnType<typeof createEditorThumbnailCache>,
  key: string,
  render: () => Blob,
): Promise<Blob> {
  const cached = await cache.get(key);
  if (cached !== undefined) return cached;
  const png = render();
  await cache.put(key, png);
  return png;
}

Deno.test("a thumbnail rendered once is not rendered again after a reload", async () => {
  const store = createMemoryGenerationCacheStore();
  let renders = 0;
  const render = () => {
    renders += 1;
    return new Blob([PNG], { type: "image/png" });
  };
  const key = "sha256:abc:1";

  const first: GenerationCache = await createMemoryGenerationCache(
    { engineVersion: "0.1.0" },
    store,
  );
  const session = createEditorThumbnailCache(() => first);
  assertEquals(await session.get("missing:1"), undefined);
  await thumbnail(session, key, render);
  assertEquals(store.keys("thumbnail").length, 1, "stored in the thumbnail namespace");

  const reloaded: GenerationCache = await createMemoryGenerationCache(
    { engineVersion: "0.1.0" },
    store,
  );
  const blob = await thumbnail(createEditorThumbnailCache(() => reloaded), key, render);
  assertEquals(renders, 1);
  assertEquals(blob.type, "image/png");
  assertEquals(new Uint8Array(await blob.arrayBuffer()), PNG);
});
