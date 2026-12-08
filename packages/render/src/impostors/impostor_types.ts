/**
 * Impostor types and constants (REN-39; M21 contract §13, ADR 0127). Three-free.
 *
 * @module
 */

/** Width of the dithered cross-fade between a mesh and its Impostor card, m (§13). */
export const IMPOSTOR_FADE_M = 4;

/** What `renderer.impostors.stats` reports. */
export interface ImpostorStats {
  /** Impostor species baked for the current Level. */
  readonly species: number;
  /** Instances drawn as Impostor cards in the last Frame. */
  readonly instances: number;
  /** GPU bytes of the Impostor atlases. */
  readonly atlasBytes: number;
  /** Wall time spent baking atlases since the Level load began, ms. */
  readonly bakedMs: number;
}

/** `renderer.impostors`: the Impostors of the current Level. */
export interface RenderImpostors {
  readonly stats: ImpostorStats;
}
