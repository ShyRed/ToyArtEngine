/**
 * Open World ring decor (PERF-06; M23 contract §6.2), three-free: a Chunk's Recipe Entity (one
 * with `criticalInput` at full detail) whose Chunk square lies beyond the decor cull distance from
 * the camera runs its Recipe without the decor steps (`input.decor: false`), like low-detail
 * Chunks run only their terrain dressing. When the Chunk comes within range it regenerates with
 * decor through the usual change path of `recipe_content.ts`.
 *
 * - The distance is horizontal, from the camera to the nearest point of the Chunk's 64 m square,
 *   so a Chunk never loses decor the vertex fade would still show.
 * - A Chunk gains decor at the cull distance and drops it only beyond the cull distance plus
 *   {@link RING_DECOR_HYSTERESIS_M}, so a camera moving along a boundary does not regenerate the
 *   Chunk back and forth.
 * - Only step Recipes that place a Recipe tagged `decor` are affected: a Gameplay Object's Recipe
 *   in the same Chunk never regenerates for it.
 * - Without a camera (headless, tests) every Chunk keeps its decor.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type { RecipeLibrary } from "@toyart/procgen";
import { isDecorRecipe } from "@toyart/procgen/generators";
import { DECOR_CELL_M } from "./decor_cells.ts";

/** The edge of a Chunk, metres (the Critical Generators' grid). */
export const RING_DECOR_CHUNK_M = 64;

/**
 * Metres beyond the decor cull distance a Chunk with decor keeps it (TUNED: one Decor Cell), so
 * a camera on the boundary does not regenerate the Chunk back and forth.
 */
export const RING_DECOR_HYSTERESIS_M = DECOR_CELL_M;

/** Where the ring decor rule reads the camera and the decor cull distance. */
export interface RingDecorView {
  /** The camera's World Position, or null before there is one. */
  camera(): Readonly<Vec3> | null;
  /** `LAYER_CULL_DISTANCE.decor × drawDistanceScale`, metres. */
  cullDistance(): number;
}

/**
 * True when Chunk (`chunkX`, `chunkZ`) runs with decor: the horizontal distance from `camera` to
 * the nearest point of its square is within `cullDistance`, or within `cullDistance +`
 * {@link RING_DECOR_HYSTERESIS_M} while it already has decor (`hadDecor`). Pure and
 * allocation-free (compared squared: no fractional number crosses a call).
 */
export function chunkKeepsDecor(
  hadDecor: boolean,
  chunkX: number,
  chunkZ: number,
  camera: Readonly<Vec3>,
  cullDistance: number,
): boolean {
  const minX = chunkX * RING_DECOR_CHUNK_M;
  const minZ = chunkZ * RING_DECOR_CHUNK_M;
  let dx = 0;
  if (camera.x < minX) dx = minX - camera.x;
  else if (camera.x > minX + RING_DECOR_CHUNK_M) dx = camera.x - minX - RING_DECOR_CHUNK_M;
  let dz = 0;
  if (camera.z < minZ) dz = minZ - camera.z;
  else if (camera.z > minZ + RING_DECOR_CHUNK_M) dz = camera.z - minZ - RING_DECOR_CHUNK_M;
  const reach = cullDistance + (hadDecor ? RING_DECOR_HYSTERESIS_M : 0);
  return dx * dx + dz * dz <= reach * reach;
}

/** True when a step Recipe places a Recipe tagged `decor` (what `input.decor: false` drops). */
export function hasDecorSteps(library: RecipeLibrary, recipe: string): boolean {
  if (!library.has(recipe)) return false;
  for (const step of library.get(recipe).steps) {
    for (const placement of step.place) {
      if (isDecorRecipe(library, placement.recipe)) return true;
    }
  }
  return false;
}
