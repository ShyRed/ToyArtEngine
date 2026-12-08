/**
 * The storage seam of the Generation Cache (M21 contract §11.3): what the least-recently-used
 * cache (`stored_cache.ts`) needs from a persistent store. IndexedDB implements it in the browser
 * (`indexed_db_store.ts`); an in-memory store implements it for tests (`memory_cache.ts`).
 *
 * Every method may reject; the cache treats any rejection as a failure and turns itself into a
 * no-op for the session (invariant I4).
 *
 * @module
 */

import type { GenerationCacheNamespace } from "./generation_cache.ts";

/** What the cache keeps in memory per entry: enough to order and size entries without bytes. */
export interface CacheEntryInfo {
  readonly namespace: GenerationCacheNamespace;
  /** The stored (hashed) key. */
  readonly key: string;
  /** Size of the stored bytes. */
  readonly bytes: number;
  /** When it was last read or written (the cache's injected clock, ms). */
  lastUsed: number;
}

/** A persistent byte store with entry metadata. */
export interface GenerationCacheStore {
  /** Every entry's metadata (read once when the cache opens). */
  entries(): Promise<CacheEntryInfo[]>;
  /** The bytes of an entry, or null when they are gone. */
  read(namespace: GenerationCacheNamespace, key: string): Promise<Uint8Array | null>;
  /** Stores bytes and metadata together. */
  write(entry: CacheEntryInfo, bytes: Uint8Array): Promise<void>;
  /** Updates an entry's `lastUsed`. */
  touch(entry: CacheEntryInfo): Promise<void>;
  /** Deletes an entry's bytes and metadata. */
  remove(namespace: GenerationCacheNamespace, key: string): Promise<void>;
}
