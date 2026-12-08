/**
 * Texture Bakes (PROC-33; M21 contract §11.2, ADR 0126): the three-free types of
 * `renderer.bakes`, the GPU-baked tileable detail textures of the current Level.
 *
 * @module
 */

/** `renderer.bakes`: GPU Texture Bakes for the current Level. */
export interface TextureBakes {
  readonly stats: TextureBakeStats;
  /** Resolves when every requested bake is resident (from cache or rendered). */
  whenIdle(): Promise<void>;
}

/** Counters of the Texture Bakes. */
export interface TextureBakeStats {
  /** Textures alive. */
  readonly resident: number;
  /** GPU bytes, mips included. */
  readonly gpuBytes: number;
  /** Bakes rendered since start. */
  readonly rendered: number;
  readonly cacheHits: number;
  readonly cacheMisses: number;
  /** Wall time spent baking or uploading since the Level load began, ms. */
  readonly totalMs: number;
}
