/**
 * The session Generation Cache (M21 contract §11.3): keys use the engine version the engine set
 * (major.minor), `enabled = false` bypasses the cache without lookups, and the hit and miss
 * counters count only lookups that reached the cache.
 */

import { assertEquals } from "@std/assert";
import { generationCacheKey } from "./cache_key.ts";
import type { GenerationCacheOptions } from "./generation_cache.ts";
import { createMemoryGenerationCache, createMemoryGenerationCacheStore } from "./memory_cache.ts";
import { createSessionGenerationCache } from "./session_cache.ts";

const bytes = (length: number, fill = 7) => new Uint8Array(length).fill(fill);

Deno.test("keys hash the engine version the session was given (major.minor)", async () => {
  const store = createMemoryGenerationCacheStore();
  const opened: GenerationCacheOptions[] = [];
  const session = createSessionGenerationCache((options) => {
    opened.push(options);
    return createMemoryGenerationCache(options, store);
  });
  session.engineVersion = "1.4.2";
  await session.put("figure", "toyFigure@1:5:{}", bytes(8));
  assertEquals(opened, [{ engineVersion: "1.4.2" }]);
  assertEquals(store.keys("figure"), [
    await generationCacheKey("figure", "toyFigure@1:5:{}", "1.4"),
  ]);
  assertEquals(await session.get("figure", "toyFigure@1:5:{}"), bytes(8));
  assertEquals([session.stats.hits, session.stats.misses, session.stats.bytes], [1, 0, 8]);
});

Deno.test("a disabled session cache neither looks up nor stores", async () => {
  const store = createMemoryGenerationCacheStore();
  let opens = 0;
  const session = createSessionGenerationCache((options) => {
    opens++;
    return createMemoryGenerationCache(options, store);
  });
  session.enabled = false;
  await session.put("bake", "a", bytes(4));
  assertEquals(await session.get("bake", "a"), null);
  assertEquals(opens, 0, "the cache was never opened");
  assertEquals([session.stats.hits, session.stats.misses], [0, 0]);

  session.enabled = true;
  assertEquals(await session.get("bake", "a"), null);
  await session.put("bake", "a", bytes(4));
  assertEquals(await session.get("bake", "a"), bytes(4));
  assertEquals([session.stats.hits, session.stats.misses], [1, 1]);
});
