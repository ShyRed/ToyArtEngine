/**
 * Chunk LOD constants (M13 contract §10.2). A module of its own without imports, so exporting it
 * from `@toyart/render` does not pull the Generators (`@toyart/procgen/generators`) into a Game's
 * eager chunks.
 *
 * @module
 */

/** Share of decor a Chunk at Chunk LOD 1 or more keeps (M13 §10.2, TUNED). */
export const CHUNK_LOD_DECOR_SCALE = 0.5;
