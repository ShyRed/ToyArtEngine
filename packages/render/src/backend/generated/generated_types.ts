/**
 * The seam between the generated-content trackers (`recipe_content.ts`, `kit_grid_content.ts`,
 * three-free) and the drawables (`generated_drawables.ts`, three.js): an owner Entity hands over
 * its complete set of placements; the drawables decide instanced (two or more instances) or
 * Static Batch (one instance), color, show and replace (M11 contract §11.1–§11.5).
 *
 * @module
 */

import type { EntityId, EntityWith } from "@toyart/core";
import type { GeneratedMesh } from "@toyart/procgen";

/** An Entity that owns generated content (its `transform` places the content). */
export type GeneratedOwner = EntityWith<"transform">;

/** One mesh and its instances, in the owner's space. */
export interface GeneratedPlacement {
  /** Geometry sharing key: equal keys mean byte-equal meshes (a Kit Piece, an owner's variant). */
  readonly meshKey: string;
  readonly mesh: GeneratedMesh;
  /** 5 floats per instance: x, y, z, yaw, uniform scale. */
  readonly transforms: Float32Array;
  /** 2 floats per instance (dL, dHue degrees), or null for none. */
  readonly tints: Float32Array | null;
  /** One rank per instance, ascending. */
  readonly ranks: Float32Array;
  /** True when `decorDensity` thins the instances by rank (scatter placements). */
  readonly thins: boolean;
  /** False for Kit Grids and non-decor Recipe content: no distance fade (§11.3). */
  readonly fades: boolean;
  /**
   * Scale of every instance along the owner's X and Z only (default 1): a Kit Piece generated at
   * a clamped cell size is drawn at its grid's cell size (§9.5).
   */
  readonly footprintScale?: number;
}

/** Where the trackers hand their content. */
export interface GeneratedSink {
  /** Replaces every placement of an owner (applied under the Frame budget). */
  setOwner(owner: GeneratedOwner, placements: readonly GeneratedPlacement[]): void;
  /** Removes an owner's content (despawn, `recipe` emptied). */
  removeOwner(owner: EntityId): void;
}

/** What `RenderStats.generated` and the `generatedContent` Resource report (§11.7). */
export interface GeneratedContentStats {
  /** Instanced batches (one per mesh key, part and owner). */
  readonly batches: number;
  /** Instances held by the instanced batches. */
  readonly instances: number;
  /** Instances drawn after decor density (before the distance fade). */
  readonly visibleInstances: number;
  /** Static Batch draws (one per Chunk and Material Family). */
  readonly staticBatches: number;
  /** Pool jobs submitted by render and not settled, plus results waiting to be applied. */
  readonly pendingJobs: number;
  /** Results applied since start. */
  readonly appliedJobs: number;
}

/** Stats with every count 0 (before start, headless, no generated content). */
export const EMPTY_GENERATED_STATS: GeneratedContentStats = /* @__PURE__ */ Object.freeze({
  batches: 0,
  instances: 0,
  visibleInstances: 0,
  staticBatches: 0,
  pendingJobs: 0,
  appliedJobs: 0,
});
