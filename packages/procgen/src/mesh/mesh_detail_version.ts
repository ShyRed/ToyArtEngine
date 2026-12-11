/**
 * The Mesh Detail version (M23 §9.1): part of every Generation Cache key (`cache_key.ts`), so a
 * change of the values `computeMeshDetail` writes never reads a generated mesh, Toy Figure or
 * Impostor cached with the old ones. A separate module so the cache keys do not load the
 * generation code. Internal.
 *
 * @module
 */

/**
 * Bump on any change of Mesh Detail values (`mesh_detail_test.ts` pins them by hash).
 * 1: M21. 2: M23 (§9.1), the Sobol ray set, 12 rays and a 4-ray open probe.
 */
export const MESH_DETAIL_VERSION = 2;
