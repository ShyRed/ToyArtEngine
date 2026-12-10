/**
 * The namespaces of the Generation Cache (M21 contract §11.3, M22 §10): one IndexedDB object store
 * each. `job` arrived with PERF-14 (database version 2); database version 3 adds `portrait` (Toy
 * Figure portrait PNGs, M22 §15.2) and `thumbnail` (the editor's asset grid, M22 §10: PNG bytes
 * keyed `<asset content hash or recipe@version:seed>:<THUMBNAIL_VERSION>`).
 *
 * @module
 */

/** Every namespace, in the order the database creates their stores. */
export const GENERATION_CACHE_NAMESPACES = [
  "bake",
  "impostor",
  "figure",
  "job",
  "portrait",
  "thumbnail",
] as const;

/**
 * What a cache entry holds (`job`: a Generation Pool result; `portrait`: a Toy Figure portrait PNG;
 * `thumbnail`: an editor PNG).
 */
export type GenerationCacheNamespace = typeof GENERATION_CACHE_NAMESPACES[number];
