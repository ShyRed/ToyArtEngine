/**
 * A Recipe job's output as placements of its owner (M11 contract §11.1, §11.4): the pool group of
 * an Entity, owner- and submission-scoped mesh keys, and which batches are decor.
 *
 * @module
 */

import type { EntityId } from "@toyart/core";
import type { InstanceBatch, RecipeDocument, RecipeLibrary, RecipeOutput } from "@toyart/procgen";
import { INSTANCE_TINT_FLOATS, INSTANCE_TRANSFORM_FLOATS } from "@toyart/procgen/generators";
import type { GeneratedPlacement } from "./generated_types.ts";

/** The Recipe tag that marks placed content as decor: thinned by `decorDensity`, faded. */
export const DECOR_TAG = "decor";

/** Share of decor a Chunk at Chunk LOD 1 or more keeps (M13 §10.2, TUNED). */
export const CHUNK_LOD_DECOR_SCALE = 0.5;

/** True when a batch's placed Recipe (`<recipe>#<variant>`) is tagged {@link DECOR_TAG}. */
export function placesDecor(library: RecipeLibrary, meshKey: string): boolean {
  const hash = meshKey.lastIndexOf("#");
  const placed = hash < 0 ? meshKey : meshKey.slice(0, hash);
  return library.has(placed) && library.get(placed).tags.includes(DECOR_TAG);
}

/**
 * The step id a low-detail job puts the Chunk Summary's terrain under (M13 §8.3): the Recipe's
 * first critical `terrain` step, else `"terrain"`. `terrainDressing` with `source: ""` reads the
 * first terrain output whatever its id.
 */
export function lowDetailTerrainStep(document: RecipeDocument): string {
  const step = document.steps.find((entry) =>
    entry.side === "critical" && entry.generator === "terrain"
  );
  return step?.id ?? "terrain";
}

/** The pool group of an Entity's Recipe jobs. */
export function groupOf(id: EntityId): string {
  return `entity:${id}`;
}

/**
 * A Recipe output as placements of an owner: mesh keys scoped to the owner and to the submission
 * `revision` (`entity:<id>@<revision>/<key>`); `isDecor(meshKey)` decides which batches thin with
 * `decorDensity`, fade and drop their shadow. `decorScale` < 1 (Chunk LOD, M13 §10.2) keeps only
 * the decor instances whose rank is below it and stretches their ranks to 0..1, so the Quality
 * Preset's density then thins what is left: the decor density times `decorScale`.
 */
export function placementsOf(
  owner: EntityId,
  revision: number,
  output: RecipeOutput,
  isDecor: (meshKey: string) => boolean,
  decorScale = 1,
): GeneratedPlacement[] {
  const meshes = new Map(output.meshes.map((item) => [item.key, item.mesh]));
  const placements: GeneratedPlacement[] = [];
  for (const batch of output.batches) {
    const mesh = meshes.get(batch.meshKey);
    if (mesh === undefined || batch.ranks.length === 0) continue;
    const decor = isDecor(batch.meshKey);
    const kept = decor && decorScale < 1 ? scaleDecor(batch, decorScale) : batch;
    if (kept.ranks.length === 0) continue;
    placements.push({
      meshKey: `entity:${owner}@${revision}/${batch.meshKey}`,
      mesh,
      transforms: kept.transforms,
      tints: kept.tints,
      ranks: kept.ranks,
      thins: decor,
      fades: decor,
    });
  }
  return placements;
}

/** The instances of a batch with rank below `scale`, ranks divided by `scale` (order kept). */
function scaleDecor(
  batch: InstanceBatch,
  scale: number,
): Pick<InstanceBatch, "transforms" | "tints" | "ranks"> {
  let count = 0;
  for (let i = 0; i < batch.ranks.length; i++) if (batch.ranks[i] < scale) count++;
  const transforms = new Float32Array(count * INSTANCE_TRANSFORM_FLOATS);
  const tints = new Float32Array(count * INSTANCE_TINT_FLOATS);
  const ranks = new Float32Array(count);
  let at = 0;
  for (let i = 0; i < batch.ranks.length; i++) {
    if (batch.ranks[i] >= scale) continue;
    transforms.set(
      batch.transforms.subarray(i * INSTANCE_TRANSFORM_FLOATS, (i + 1) * INSTANCE_TRANSFORM_FLOATS),
      at * INSTANCE_TRANSFORM_FLOATS,
    );
    tints.set(
      batch.tints.subarray(i * INSTANCE_TINT_FLOATS, (i + 1) * INSTANCE_TINT_FLOATS),
      at * INSTANCE_TINT_FLOATS,
    );
    ranks[at++] = batch.ranks[i] / scale;
  }
  return { transforms, tints, ranks };
}
