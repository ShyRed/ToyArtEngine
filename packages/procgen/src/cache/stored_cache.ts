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

  const evictFor = async (incoming: number, keep: string) => {
    if (stats.bytes + incoming <= maxBytes) return;
    const oldest = [...entries.entries()]
      .filter(([id]) => id !== keep)
      .sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    for (const [id, entry] of oldest) {
      if (stats.bytes + incoming <= maxBytes) break;
      await store.remove(entry.namespace, entry.key);
      entries.delete(id);
      stats.bytes -= entry.bytes;
    }
  };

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
          // Gone or corrupt: forget it and generate again.
          entries.delete(slot(namespace, stored));
          stats.bytes -= entry.bytes;
          if (bytes !== null) await store.remove(namespace, stored);
          stats.misses++;
          return null;
        }
        entry.lastUsed = now();
        await store.touch(entry);
        stats.hits++;
        return bytes;
      } catch (error) {
        fail("get", error);
        stats.misses++;
        return null;
      }
    },
    async put(namespace: GenerationCacheNamespace, key: string, bytes: Uint8Array): Promise<void> {
      if (disabled || bytes.byteLength > maxBytes) return;
      try {
        const stored = await generationCacheKey(namespace, key, engineVersion);
        const id = slot(namespace, stored);
        const previous = entries.get(id);
        if (previous !== undefined) {
          entries.delete(id);
          stats.bytes -= previous.bytes;
        }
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
    },
  };
}

/** The in-memory id of an entry. */
function slot(namespace: GenerationCacheNamespace, key: string): string {
  return `${namespace}/${key}`;
}
