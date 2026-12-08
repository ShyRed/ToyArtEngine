/**
 * The Generation Cache (M21 contract §11.3, PROC-33): baked textures, Impostor atlases and Toy
 * Figure meshes kept across sessions in IndexedDB `toyart-generation`, so a second load of a
 * Level skips the GPU and Generation Pool work.
 *
 * - Implementation note (Seed): `openGenerationCache` returns the no-op cache (every `get` misses,
 *   `put` keeps nothing) until the IndexedDB store lands (stream S); the interface is final.
 *
 * @module
 */

/** What a cache entry holds. */
export type GenerationCacheNamespace = "bake" | "impostor" | "figure";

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
}

/** Default size cap of the Generation Cache: 96 MiB (TUNED). */
export const GENERATION_CACHE_MAX_BYTES: number = 96 * 1024 * 1024;

/** Opens IndexedDB `toyart-generation` v1 (one store per namespace); falls back to a no-op cache. */
export function openGenerationCache(
  _options: GenerationCacheOptions = {},
): Promise<GenerationCache> {
  return Promise.resolve(createNoopGenerationCache());
}

/** A cache that stores nothing: every `get` is a miss. */
export function createNoopGenerationCache(): GenerationCache {
  const stats = { hits: 0, misses: 0, bytes: 0, failures: 0 };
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
