/**
 * The Generation Cache (M21 contract §11.3, PROC-33): baked textures, Impostor atlases and Toy
 * Figure meshes kept across sessions in IndexedDB `toyart-generation`, so a second load of a
 * Level skips the GPU and Generation Pool work. Since PERF-14 it also keeps Generation Pool
 * results (`job`, `worker/job_cache.ts`), so a warm load starts no worker.
 *
 * `openGenerationCache` loads the store and the least-recently-used cache lazily
 * (`stored_cache.ts`, `indexed_db_store.ts`), so neither is in the eager bundle. Without
 * IndexedDB (Deno, some private modes) or when the database cannot open, it returns the no-op cache
 * with one failure counted. Tests use the in-memory store of `memory_cache.ts`.
 *
 * @module
 */

/** What a cache entry holds (`job`: a Generation Pool result; `portrait`: a Toy Figure portrait PNG, M22 §15.2). */
export type GenerationCacheNamespace = "bake" | "impostor" | "figure" | "job" | "portrait";

/** Hit, miss, size and failure counters of a Generation Cache. */
export interface GenerationCacheStats {
  readonly hits: number;
  readonly misses: number;
  /** Bytes currently stored. */
  readonly bytes: number;
  /** Quota errors and blocked opens; after one, the cache is a no-op for the session. */
  readonly failures: number;
}

/** A persistent byte cache keyed per namespace. */
export interface GenerationCache {
  /** The bytes stored under `key`, or null. */
  get(namespace: GenerationCacheNamespace, key: string): Promise<Uint8Array | null>;
  /** Stores `bytes` under `key`, evicting least-recently-used entries over `maxBytes`. */
  put(namespace: GenerationCacheNamespace, key: string, bytes: Uint8Array): Promise<void>;
  readonly stats: GenerationCacheStats;
}

/** Options of {@link openGenerationCache}. */
export interface GenerationCacheOptions {
  /** Most bytes kept (default {@link GENERATION_CACHE_MAX_BYTES}). */
  maxBytes?: number;
  /** Clock for least-recently-used order, ms (injected: no wall clock in generation code). */
  now?: () => number;
  /**
   * The engine version (`ENGINE_VERSION` of `@toyart/engine`); its major.minor goes into every
   * key, so another release never reads these entries. Default `"0.0"`.
   */
  engineVersion?: string;
}

/** Default size cap of the Generation Cache: 96 MiB (TUNED). */
export const GENERATION_CACHE_MAX_BYTES: number = 96 * 1024 * 1024;

/** Opens IndexedDB `toyart-generation` v3 (one store per namespace); falls back to a no-op cache. */
export async function openGenerationCache(
  options: GenerationCacheOptions = {},
): Promise<GenerationCache> {
  if (typeof globalThis.indexedDB === "undefined") return createNoopGenerationCache(1);
  try {
    const [{ openIndexedDbStore }, { createStoredGenerationCache }] = await Promise.all([
      import("./indexed_db_store.ts"),
      import("./stored_cache.ts"),
    ]);
    return await createStoredGenerationCache(await openIndexedDbStore(), options);
  } catch {
    return createNoopGenerationCache(1);
  }
}

/** A cache that stores nothing: every `get` is a miss. `failures` starts at the given count. */
export function createNoopGenerationCache(failures = 0): GenerationCache {
  const stats = { hits: 0, misses: 0, bytes: 0, failures };
  return {
    get() {
      stats.misses++;
      return Promise.resolve(null);
    },
    put() {
      return Promise.resolve();
    },
    stats,
  };
}
