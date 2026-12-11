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

/** `RenderStats.owners` (since M23 §4.7): the Owner Batches of Impostor owners. */
export interface OwnerBatchStats {
  /** Owner Batches alive (one draw each when visible). */
  readonly batches: number;
  /** Owners with slots. */
  readonly owners: number;
  /** Owners drawn as their mesh (fade < 1 and not hidden). */
  readonly drawnOwners: number;
}

/** {@link OwnerBatchStats} with writable fields (written in place each Frame). */
export type MutableOwnerBatchStats = { -readonly [K in keyof OwnerBatchStats]: number };

/** Owner Batch stats with every count 0 (before start, headless, no Impostor owner). */
export const EMPTY_OWNER_BATCH_STATS: OwnerBatchStats = /* @__PURE__ */ Object.freeze({
  batches: 0,
  owners: 0,
  drawnOwners: 0,
});
