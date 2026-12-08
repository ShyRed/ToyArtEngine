/**
 * An in-memory {@link GenerationCacheStore} (M21 contract §11.3): the fake the Generation Cache
 * tests run against in Deno (no IndexedDB there), with failure injection: a byte quota that
 * rejects writes like `QuotaExceededError`, and operations that reject on demand.
 *
 * @module
 */

import type { CacheEntryInfo, GenerationCacheStore } from "./cache_store.ts";
import type {
  GenerationCache,
  GenerationCacheNamespace,
  GenerationCacheOptions,
} from "./generation_cache.ts";
import { createStoredGenerationCache } from "./stored_cache.ts";

/** A store operation that may be told to fail. */
export type MemoryStoreOperation = "entries" | "read" | "write" | "touch" | "remove";

/** Options of {@link createMemoryGenerationCacheStore}. */
export interface MemoryStoreOptions {
  /** Writes that would hold more than this many bytes reject (a full disk or quota). */
  readonly quotaBytes?: number;
}

/** The in-memory store with its test controls. */
export interface MemoryGenerationCacheStore extends GenerationCacheStore {
  /** Makes every later call of `operation` reject. */
  failOn(operation: MemoryStoreOperation): void;
  /** Bytes held now. */
  readonly heldBytes: number;
  /** Stored (hashed) keys per namespace, for assertions. */
  keys(namespace: GenerationCacheNamespace): string[];
}

/** A fresh in-memory store. */
export function createMemoryGenerationCacheStore(
  options: MemoryStoreOptions = {},
): MemoryGenerationCacheStore {
  const records = new Map<string, { info: CacheEntryInfo; bytes: Uint8Array }>();
  const failing = new Set<MemoryStoreOperation>();
  let held = 0;
  const id = (namespace: string, key: string) => `${namespace}/${key}`;
  const check = (operation: MemoryStoreOperation) => {
    if (failing.has(operation)) throw new Error(`memory store: ${operation} fails (injected)`);
  };
  return {
    failOn: (operation) => void failing.add(operation),
    get heldBytes() {
      return held;
    },
    keys: (namespace) =>
      [...records.values()].filter((record) => record.info.namespace === namespace)
        .map((record) => record.info.key),
    entries() {
      check("entries");
      return Promise.resolve([...records.values()].map((record) => ({ ...record.info })));
    },
    read(namespace, key) {
      check("read");
      const record = records.get(id(namespace, key));
      return Promise.resolve(record === undefined ? null : record.bytes.slice());
    },
    write(entry, bytes) {
      check("write");
      const previous = records.get(id(entry.namespace, entry.key));
      const next = held - (previous?.bytes.byteLength ?? 0) + bytes.byteLength;
      if (options.quotaBytes !== undefined && next > options.quotaBytes) {
        return Promise.reject(new DOMException("quota exceeded", "QuotaExceededError"));
      }
      records.set(id(entry.namespace, entry.key), { info: { ...entry }, bytes: bytes.slice() });
      held = next;
      return Promise.resolve();
    },
    touch(entry) {
      check("touch");
      const record = records.get(id(entry.namespace, entry.key));
      if (record !== undefined) record.info.lastUsed = entry.lastUsed;
      return Promise.resolve();
    },
    remove(namespace, key) {
      check("remove");
      const record = records.get(id(namespace, key));
      if (record !== undefined) {
        held -= record.bytes.byteLength;
        records.delete(id(namespace, key));
      }
      return Promise.resolve();
    },
  };
}

/** A Generation Cache over a fresh (or the given) in-memory store. */
export function createMemoryGenerationCache(
  options: GenerationCacheOptions = {},
  store: GenerationCacheStore = createMemoryGenerationCacheStore(),
): Promise<GenerationCache> {
  return createStoredGenerationCache(store, options);
}
