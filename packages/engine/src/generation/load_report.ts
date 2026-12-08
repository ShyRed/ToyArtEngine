/**
 * The generation load report of a Level (M21 contract §18.1, PERF-14): how long meshes, Texture
 * Bakes, Toy Figures, Impostors and the pipeline warm-up took, and how well the Generation Cache
 * served them. Read through `__toyart.generation.loadReport()`.
 *
 * - Implementation note (Seed): no report is recorded yet, so `loadReport()` answers null; the
 *   recording lands with streams S and Q.
 *
 * @module
 */

/** One Level load's generation timings and cache use. */
export interface GenerationLoadReport {
  readonly level: string;
  /** "warm" when at least 80 % of cache lookups hit; "off" when the cache is bypassed. */
  readonly cache: "cold" | "warm" | "off";
  readonly meshesMs: number;
  readonly bakesMs: number;
  readonly figuresMs: number;
  readonly impostorsMs: number;
  readonly warmUpMs: number;
  /** meshes + bakes + figures + Impostors + warm-up, wall time from content applied to warm-up done. */
  readonly totalMs: number;
  readonly cacheHits: number;
  readonly cacheMisses: number;
  readonly firstPlayableMs: number;
}

/** Share of cache lookups that must hit for a load to count as "warm". */
export const WARM_CACHE_HIT_SHARE = 0.8;

/** The cache label of a load from its lookups (no lookups and a bypassed cache: "off"). */
export function loadCacheLabel(
  hits: number,
  misses: number,
  bypassed: boolean,
): GenerationLoadReport["cache"] {
  if (bypassed) return "off";
  const lookups = hits + misses;
  return lookups > 0 && hits / lookups >= WARM_CACHE_HIT_SHARE ? "warm" : "cold";
}
