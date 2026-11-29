/**
 * The value of a loaded `mesh` Asset (M04 §12.2, §18.2): the `ModelAsset` seam plus what render
 * itself needs to build instances. Internal.
 *
 * @module
 */

import type { ModelAsset } from "../seams.ts";
import type { TraversableObject } from "../three_types_skinning.ts";

export type { ModelAsset } from "../seams.ts";

/** `userData` key of a glTF mesh: the index of its glTF material (manifest `meta.materials`). */
export const MATERIAL_INDEX_KEY = "toyartMaterialIndex";
/** `userData` key of a glTF mesh with an embedded base color map: the glTF texture index. */
export const MAP_INDEX_KEY = "toyartMapIndex";

/** A loaded mesh Asset as the `mesh` loader returns it. */
export interface LoadedModelAsset extends ModelAsset {
  /** One instance of the scene: `SkeletonUtils.clone` when skinned (fresh bones), else `clone()`. */
  instantiate(): TraversableObject;
  /** Estimated GPU bytes (attributes, indices, embedded textures). */
  readonly gpuBytes: number;
}

/** True for a value the `mesh` loader produced (a handle without a loader holds its manifest entry). */
export function isLoadedModelAsset(value: unknown): value is LoadedModelAsset {
  return typeof value === "object" && value !== null &&
    typeof (value as Partial<LoadedModelAsset>).instantiate === "function" &&
    typeof (value as Partial<LoadedModelAsset>).scene === "object";
}
