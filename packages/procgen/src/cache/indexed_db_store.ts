/**
 * The IndexedDB {@link GenerationCacheStore} (M21 contract §11.3): database `toyart-generation`
 * version 3 with one object store per namespace (`bake`, `impostor`, `figure`, since version 2
 * `job` and since version 3 `portrait` and `thumbnail`: the bytes under the hashed key) and an
 * `entries` store of metadata (namespace, key, size, last use), so opening the cache never reads
 * the bytes. An upgrade only adds the missing stores;
 * a connection closes when another page upgrades the database, so it never blocks that upgrade
 * (its cache then fails and turns into a no-op). DOM-only; loaded lazily by `openGenerationCache`.
 *
 * @module
 */

import type { CacheEntryInfo, GenerationCacheStore } from "./cache_store.ts";
import { GENERATION_CACHE_NAMESPACES } from "./cache_namespaces.ts";
import type { GenerationCacheNamespace } from "./generation_cache.ts";

/** The database name. */
export const GENERATION_CACHE_DATABASE = "toyart-generation";
/** The database version. */
export const GENERATION_CACHE_DATABASE_VERSION = 3;
/** The byte stores, one per namespace. */
const NAMESPACES: readonly GenerationCacheNamespace[] = GENERATION_CACHE_NAMESPACES;
/** The metadata store. */
const ENTRIES = "entries";

/** One `entries` record. */
interface EntryRecord {
  readonly id: string;
  readonly namespace: GenerationCacheNamespace;
  readonly key: string;
  readonly bytes: number;
  readonly lastUsed: number;
}

/** Opens (creating on first use) the database; rejects when blocked, denied or unavailable. */
export async function openIndexedDbStore(
  factory: IDBFactory = globalThis.indexedDB,
): Promise<GenerationCacheStore> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open(GENERATION_CACHE_DATABASE, GENERATION_CACHE_DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const created = request.result;
      for (const namespace of NAMESPACES) {
        if (!created.objectStoreNames.contains(namespace)) created.createObjectStore(namespace);
      }
      if (!created.objectStoreNames.contains(ENTRIES)) {
        created.createObjectStore(ENTRIES, { keyPath: "id" });
      }
    };
    request.onsuccess = () => {
      const opened = request.result;
      opened.onversionchange = () => opened.close();
      resolve(opened);
    };
    request.onerror = () => reject(request.error ?? new Error("indexedDB.open failed"));
    request.onblocked = () => reject(new Error("indexedDB.open is blocked"));
  });
  return {
    entries: () =>
      run(db, [ENTRIES], "readonly", (tx) => tx.objectStore(ENTRIES).getAll())
        .then((records) =>
          (records as EntryRecord[]).map((record) => ({
            namespace: record.namespace,
            key: record.key,
            bytes: record.bytes,
            lastUsed: record.lastUsed,
          }))
        ),
    read: (namespace, key) =>
      run(db, [namespace], "readonly", (tx) => tx.objectStore(namespace).get(key))
        .then((value) => value instanceof Uint8Array ? value : null),
    write: (entry, bytes) =>
      run(db, [entry.namespace, ENTRIES], "readwrite", (tx) => {
        tx.objectStore(entry.namespace).put(bytes, entry.key);
        return tx.objectStore(ENTRIES).put(record(entry));
      }).then(() => undefined),
    touch: (entry) =>
      run(db, [ENTRIES], "readwrite", (tx) => tx.objectStore(ENTRIES).put(record(entry)))
        .then(() => undefined),
    remove: (namespace, key) =>
      run(db, [namespace, ENTRIES], "readwrite", (tx) => {
        tx.objectStore(namespace).delete(key);
        return tx.objectStore(ENTRIES).delete(`${namespace}/${key}`);
      }).then(() => undefined),
  };
}

function record(entry: CacheEntryInfo): EntryRecord {
  return {
    id: `${entry.namespace}/${entry.key}`,
    namespace: entry.namespace,
    key: entry.key,
    bytes: entry.bytes,
    lastUsed: entry.lastUsed,
  };
}

/**
 * Runs `body` in one transaction and resolves with the result of the request it returns once the
 * transaction completes (so a write is durable before the promise resolves).
 */
function run(
  db: IDBDatabase,
  stores: readonly string[],
  mode: IDBTransactionMode,
  body: (tx: IDBTransaction) => IDBRequest,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([...stores], mode);
    const request = body(tx);
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error ?? request.error ?? new Error("transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("transaction aborted"));
  });
}
