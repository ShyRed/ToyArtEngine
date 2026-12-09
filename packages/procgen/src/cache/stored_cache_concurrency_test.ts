/**
 * The Generation Cache under overlapping calls (M21 contract §11.3): impostor bakes, figures and
 * Texture Bakes put at the same time, so eviction and the corrupt-entry path must never subtract
 * one entry twice, and the byte count must match the store and stay within `maxBytes`.
 */

import { assertEquals } from "@std/assert";
import type { CacheEntryInfo, GenerationCacheStore } from "./cache_store.ts";
import { createMemoryGenerationCache, createMemoryGenerationCacheStore } from "./memory_cache.ts";

const bytes = (length: number, fill = 7) => new Uint8Array(length).fill(fill);

/** Lets other pending calls run, like an IndexedDB transaction does. */
const yieldTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** The in-memory store whose `remove` and `read` yield before they act. */
function yieldingStore(options: { corruptReads?: boolean } = {}) {
  const inner = createMemoryGenerationCacheStore();
  const store: GenerationCacheStore & { readonly heldBytes: number } = {
    get heldBytes() {
      return inner.heldBytes;
    },
    entries: () => inner.entries(),
    async read(namespace, key) {
      await yieldTurn();
      const read = await inner.read(namespace, key);
      // A truncated record: the size no longer matches the metadata.
      return options.corruptReads && read !== null ? read.subarray(1) : read;
    },
    write: (entry: CacheEntryInfo, data: Uint8Array) => inner.write(entry, data),
    touch: (entry: CacheEntryInfo) => inner.touch(entry),
    async remove(namespace, key) {
      await yieldTurn();
      await inner.remove(namespace, key);
    },
  };
  return store;
}

Deno.test("concurrent puts near maxBytes never evict an entry twice", async () => {
  let time = 1000;
  const store = yieldingStore();
  const cache = await createMemoryGenerationCache({ maxBytes: 100, now: () => time++ }, store);
  await cache.put("bake", "x", bytes(40));
  await cache.put("bake", "y", bytes(40));

  await Promise.all([
    cache.put("impostor", "a", bytes(30)),
    cache.put("figure", "b", bytes(30)),
  ]);

  assertEquals(cache.stats.bytes, store.heldBytes, "the count matches the stored bytes");
  assertEquals(cache.stats.bytes <= 100, true, `${cache.stats.bytes} bytes over the cap`);
  assertEquals(cache.stats.failures, 0);
  assertEquals((await cache.get("impostor", "a"))?.length, 30);
  assertEquals((await cache.get("figure", "b"))?.length, 30);
});

Deno.test("two gets of one corrupt entry forget it once", async () => {
  const store = yieldingStore({ corruptReads: true });
  const cache = await createMemoryGenerationCache({ maxBytes: 100 }, store);
  await cache.put("bake", "a", bytes(20));
  await cache.put("bake", "b", bytes(30));

  const [first, second] = await Promise.all([cache.get("bake", "a"), cache.get("bake", "a")]);

  assertEquals([first, second], [null, null]);
  assertEquals(cache.stats.bytes, 30, "only a's 20 bytes are dropped");
  assertEquals(store.heldBytes, 30);
});
