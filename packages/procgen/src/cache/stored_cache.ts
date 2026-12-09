/**
 * The Generation Cache over a {@link GenerationCacheStore} (M21 contract §11.3, ADR 0126): hashed
 * keys (`cache_key.ts`), least-recently-used eviction over `maxBytes` across all namespaces, hit
 * and miss counters, and the best-effort rule: the first failure of the store (quota, blocked
 * transaction, corrupt entry) is counted, logged once at debug level, and turns the cache into a
 * no-op for the session. Generation never waits on a broken cache.
 *
 * Loaded lazily (`openGenerationCache` imports it with the first generation job).
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import { generationCacheKey } from "./cache_key.ts";
import type { CacheEntryInfo, GenerationCacheStore } from "./cache_store.ts";
import {
  GENERATION_CACHE_MAX_BYTES,
  type GenerationCache,
  type GenerationCacheNamespace,
  type GenerationCacheOptions,
} from "./generation_cache.ts";

/** Mutable counters behind {@link GenerationCache.stats}. */
interface Counters {
  hits: number;
  misses: number;
  bytes: number;
  failures: number;
}

/**
 * Opens a cache over `store`: reads every entry's metadata once, then serves `get`/`put`. A store
 * whose metadata cannot be read gives a no-op cache with one failure counted.
 */
export async function createStoredGenerationCache(
  store: GenerationCacheStore,
  options: GenerationCacheOptions = {},
): Promise<GenerationCache> {
  const maxBytes = options.maxBytes ?? GENERATION_CACHE_MAX_BYTES;
  const now = options.now ?? (() => Date.now());
  const engineVersion = options.engineVersion ?? "0.0";
  const stats: Counters = { hits: 0, misses: 0, bytes: 0, failures: 0 };
  const entries = new Map<string, CacheEntryInfo>();
  let disabled = false;

  const fail = (operation: string, error: unknown) => {
    stats.failures++;
    if (disabled) return;
    disabled = true;
    getLogger("procgen").debug(
      `Generation Cache disabled for this session: ${operation} failed (${String(error)}).`,
    );
  };

  try {
    for (const entry of await store.entries()) {
      entries.set(slot(entry.namespace, entry.key), entry);
      stats.bytes += entry.bytes;
    }
  } catch (error) {
    fail("reading the entries", error);
  }

  /**
   * Drops `entry` from the in-memory index and the byte count, unless another operation already
   * dropped or replaced it while this one awaited the store. True when it was dropped here.
   */
  const forget = (id: string, entry: CacheEntryInfo): boolean => {
    if (entries.get(id) !== entry) return false;
    entries.delete(id);
    stats.bytes -= entry.bytes;
    return true;
  };

  const evictFor = async (incoming: number, keep: string) => {
    if (stats.bytes + incoming <= maxBytes) return;
    const oldest = [...entries.entries()]
      .filter(([id]) => id !== keep)
      .sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    for (const [id, entry] of oldest) {
      if (stats.bytes + incoming <= maxBytes) break;
      // Taken before the await, so a concurrent `get` never subtracts the same entry again.
      if (!forget(id, entry)) continue;
      await store.remove(entry.namespace, entry.key);
    }
  };

  const putNow = async (
    namespace: GenerationCacheNamespace,
    key: string,
    bytes: Uint8Array,
  ): Promise<void> => {
    if (disabled || bytes.byteLength > maxBytes) return;
    try {
      const stored = await generationCacheKey(namespace, key, engineVersion);
      const id = slot(namespace, stored);
      const previous = entries.get(id);
      if (previous !== undefined) forget(id, previous);
      await evictFor(bytes.byteLength, id);
      const entry: CacheEntryInfo = {
        namespace,
        key: stored,
        bytes: bytes.byteLength,
        lastUsed: now(),
      };
      await store.write(entry, bytes);
      entries.set(id, entry);
      stats.bytes += entry.bytes;
    } catch (error) {
      fail("put", error);
    }
  };

  // Puts run one at a time: eviction and write of one put see the bytes of the puts before it,
  // so concurrent puts (one per baked species, figure and bake) never evict the same entry twice
  // or together overshoot `maxBytes`.
  let putQueue: Promise<void> = Promise.resolve();

  return {
    stats,
    async get(namespace: GenerationCacheNamespace, key: string): Promise<Uint8Array | null> {
      if (disabled) {
        stats.misses++;
        return null;
      }
      try {
        const stored = await generationCacheKey(namespace, key, engineVersion);
        const entry = entries.get(slot(namespace, stored));
        if (entry === undefined) {
          stats.misses++;
          return null;
        }
        const bytes = await store.read(namespace, stored);
        if (bytes === null || bytes.byteLength !== entry.bytes) {
          // Gone or corrupt: forget it (unless a put or an eviction got there first) and generate
          // again.
          if (forget(slot(namespace, stored), entry) && bytes !== null) {
            await store.remove(namespace, stored);
          }
          stats.misses++;
          return null;
        }
        entry.lastUsed = now();
        // An entry evicted or replaced meanwhile is not touched back into the store's metadata.
        if (entries.get(slot(namespace, stored)) === entry) await store.touch(entry);
        stats.hits++;
        return bytes;
      } catch (error) {
        fail("get", error);
        stats.misses++;
        return null;
      }
    },
    put(namespace: GenerationCacheNamespace, key: string, bytes: Uint8Array): Promise<void> {
      const run = putQueue.then(() => putNow(namespace, key, bytes));
      putQueue = run;
      return run;
    },
  };
}

/** The in-memory id of an entry. */
function slot(namespace: GenerationCacheNamespace, key: string): string {
  return `${namespace}/${key}`;
}
