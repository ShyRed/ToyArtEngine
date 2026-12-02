/**
 * A Recipe job's output as placements of its owner (M11 contract §11.1, §11.4): the pool group of
 * an Entity, owner- and submission-scoped mesh keys, and which batches are decor.
 *
 * @module
 */

import type { EntityId } from "@toyart/core";
import type { RecipeLibrary, RecipeOutput } from "@toyart/procgen";
import type { GeneratedPlacement } from "./generated_types.ts";

/** The Recipe tag that marks placed content as decor: thinned by `decorDensity`, faded. */
export const DECOR_TAG = "decor";

/** True when a batch's placed Recipe (`<recipe>#<variant>`) is tagged {@link DECOR_TAG}. */
export function placesDecor(library: RecipeLibrary, meshKey: string): boolean {
  const hash = meshKey.lastIndexOf("#");
  const placed = hash < 0 ? meshKey : meshKey.slice(0, hash);
  return library.has(placed) && library.get(placed).tags.includes(DECOR_TAG);
}

/** The pool group of an Entity's Recipe jobs. */
export function groupOf(id: EntityId): string {
  return `entity:${id}`;
}

/**
 * A Recipe output as placements of an owner: mesh keys scoped to the owner and to the submission
 * `revision` (`entity:<id>@<revision>/<key>`); `isDecor(meshKey)` decides which batches thin with
 * `decorDensity`, fade and drop their shadow.
 */
export function placementsOf(
  owner: EntityId,
  revision: number,
  output: RecipeOutput,
  isDecor: (meshKey: string) => boolean,
): GeneratedPlacement[] {
  const meshes = new Map(output.meshes.map((item) => [item.key, item.mesh]));
  const placements: GeneratedPlacement[] = [];
  for (const batch of output.batches) {
    const mesh = meshes.get(batch.meshKey);
    if (mesh === undefined || batch.ranks.length === 0) continue;
    const decor = isDecor(batch.meshKey);
    placements.push({
      meshKey: `entity:${owner}@${revision}/${batch.meshKey}`,
      mesh,
      transforms: batch.transforms,
      tints: batch.tints,
      ranks: batch.ranks,
      thins: decor,
      fades: decor,
    });
  }
  return placements;
}
