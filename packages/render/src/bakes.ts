/**
 * Texture Bakes (PROC-33; M21 contract §11.2, ADR 0126): the three-free types of
 * `renderer.bakes`, the GPU-baked tileable detail textures of the current Level.
 *
 * @module
 */

/** `renderer.bakes`: GPU Texture Bakes for the current Level. */
export interface TextureBakes {
  readonly stats: TextureBakeStats;
  /**
   * Resolves when every requested bake is resident (from cache or rendered). Bakes the cache
   * missed render after the first playable Frame, one per drawn Frame; asking this renders the
   * remaining ones at once (frozen-time captures wait for it).
   */
  whenIdle(): Promise<void>;
  /**
   * Resolves when every requested bake has its Generation Cache answer: hits are resident, and
   * misses wait to render in play (their recipe pipelines are compiled). The Level warm-up awaits
   * this, not {@link whenIdle}, so cache misses stay off the first-playable path.
   */
  whenCached(): Promise<void>;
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
