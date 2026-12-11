/**
 * The Generation Cache (M21 contract §11.3, §20.1) against the in-memory store: hits and misses,
 * hashed keys with the engine's major.minor and the Mesh Detail version, least-recently-used
 * eviction by the injected clock, and failures that turn the cache into a no-op for the session.
 */

import { assert, assertEquals, assertNotEquals } from "@std/assert";
import { captureLogs, setLogLevel } from "@toyart/core";
import { engineMajorMinor, generationCacheKey } from "./cache_key.ts";
import { MESH_DETAIL_VERSION } from "../mesh/mesh_detail_version.ts";
import { createNoopGenerationCache, openGenerationCache } from "./generation_cache.ts";
import { createMemoryGenerationCache, createMemoryGenerationCacheStore } from "./memory_cache.ts";

const bytes = (length: number, fill = 7) => new Uint8Array(length).fill(fill);

/** A clock the test advances by hand. */
function manualClock() {
  let time = 1000;
  return { now: () => time, advance: (ms: number) => void (time += ms) };
}

Deno.test("a put is a hit afterwards; an unknown key is a miss", async () => {
  const cache = await createMemoryGenerationCache({ engineVersion: "0.1.0" });
  assertEquals(await cache.get("bake", "a"), null);
  await cache.put("bake", "a", bytes(16, 3));
  assertEquals(await cache.get("bake", "a"), bytes(16, 3));
  assertEquals(await cache.get("impostor", "a"), null, "namespaces are separate");
  assertEquals(cache.stats, { hits: 1, misses: 2, bytes: 16, failures: 0 });
});

Deno.test("keys carry the Mesh Detail version, so new Mesh Detail values miss old entries (M23 §9.1)", async () => {
  const canonical = JSON.stringify([
    "toyart-generation",
    "job",
    "k",
    "0.1",
    `meshDetail@${MESH_DETAIL_VERSION}`,
  ]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  const expected = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  assertEquals(await generationCacheKey("job", "k", "0.1.0"), expected);
});

Deno.test("keys are sha-256 hex of the parts and the engine's major.minor", async () => {
  const key = await generationCacheKey("bake", "bake:grain@1", "0.1.0");
  assert(/^[0-9a-f]{64}$/.test(key), key);
  assertEquals(key, await generationCacheKey("bake", "bake:grain@1", "0.1.7"));
  assertNotEquals(key, await generationCacheKey("bake", "bake:grain@1", "0.2.0"));
  assertNotEquals(key, await generationCacheKey("figure", "bake:grain@1", "0.1.0"));
  assertEquals(engineMajorMinor("1.12.3-pre.1"), "1.12");

  const store = createMemoryGenerationCacheStore();
  const old = await createMemoryGenerationCache({ engineVersion: "0.1.0" }, store);
  await old.put("bake", "k", bytes(4));
  assertEquals(store.keys("bake"), [await generationCacheKey("bake", "k", "0.1")]);
  const next = await createMemoryGenerationCache({ engineVersion: "0.2.0" }, store);
  assertEquals(await next.get("bake", "k"), null, "another release never reads old entries");
});

Deno.test("entries survive a reopen of the same store", async () => {
  const store = createMemoryGenerationCacheStore();
  const first = await createMemoryGenerationCache({}, store);
  await first.put("figure", "hero", bytes(10));
  const second = await createMemoryGenerationCache({}, store);
  assertEquals(second.stats.bytes, 10);
  assertEquals(await second.get("figure", "hero"), bytes(10));
});

Deno.test("put evicts the least recently used entries over maxBytes", async () => {
  const clock = manualClock();
  const store = createMemoryGenerationCacheStore();
  const cache = await createMemoryGenerationCache({ maxBytes: 100, now: clock.now }, store);
  await cache.put("bake", "a", bytes(40));
  clock.advance(10);
  await cache.put("bake", "b", bytes(40));
  clock.advance(10);
  assertEquals((await cache.get("bake", "a"))?.length, 40, "a is used again: b is now oldest");
  clock.advance(10);
  await cache.put("impostor", "c", bytes(40));
  assertEquals(cache.stats.bytes, 80);
  assertEquals(store.heldBytes, 80);
  assertEquals(await cache.get("bake", "b"), null, "b was evicted");
  assertEquals((await cache.get("bake", "a"))?.length, 40);
  assertEquals((await cache.get("impostor", "c"))?.length, 40);
  await cache.put("bake", "huge", bytes(101));
  assertEquals(await cache.get("bake", "huge"), null, "larger than the cap: never stored");
  assertEquals(cache.stats.bytes, 80);
});

Deno.test("replacing a key keeps one entry and its new size", async () => {
  const cache = await createMemoryGenerationCache({ maxBytes: 100 });
  await cache.put("bake", "a", bytes(30));
  await cache.put("bake", "a", bytes(50, 9));
  assertEquals(cache.stats.bytes, 50);
  assertEquals(await cache.get("bake", "a"), bytes(50, 9));
});

Deno.test("a quota error disables the cache for the session, logged once at debug", async () => {
  const store = createMemoryGenerationCacheStore({ quotaBytes: 20 });
  const cache = await createMemoryGenerationCache({}, store);
  const logs = captureLogs();
  setLogLevel("procgen", "debug");
  try {
    await cache.put("bake", "a", bytes(16));
    await cache.put("bake", "b", bytes(16)); // over the quota: rejects
    await cache.put("bake", "c", bytes(1));
  } finally {
    setLogLevel("procgen", "info");
    logs.dispose();
  }
  assertEquals(cache.stats.failures, 1);
  assertEquals(await cache.get("bake", "a"), null, "no-op after the failure");
  assertEquals(await cache.get("bake", "c"), null);
  const debug = logs.records.filter((record) => record.level === "debug");
  assertEquals(debug.length, 1);
  assert(debug[0].message.includes("Generation Cache disabled"), debug[0].message);
});

Deno.test("a store that cannot list its entries gives a no-op cache", async () => {
  const store = createMemoryGenerationCacheStore();
  store.failOn("entries");
  const cache = await createMemoryGenerationCache({}, store);
  assertEquals(cache.stats.failures, 1);
  await cache.put("bake", "a", bytes(4));
  assertEquals(await cache.get("bake", "a"), null);
});

Deno.test("a failing read is a miss and disables the cache", async () => {
  const store = createMemoryGenerationCacheStore();
  const cache = await createMemoryGenerationCache({}, store);
  await cache.put("bake", "a", bytes(4));
  store.failOn("read");
  assertEquals(await cache.get("bake", "a"), null);
  assertEquals(cache.stats.failures, 1);
  assertEquals(cache.stats.misses, 1);
});

Deno.test("without IndexedDB openGenerationCache is the no-op cache with one failure", async () => {
  const cache = await openGenerationCache();
  await cache.put("bake", "a", bytes(4));
  assertEquals(await cache.get("bake", "a"), null);
  assertEquals(cache.stats.failures, 1);
  assertEquals(createNoopGenerationCache().stats.failures, 0);
});
