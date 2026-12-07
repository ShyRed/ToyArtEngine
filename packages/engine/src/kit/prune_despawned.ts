/**
 * Pruning of kit runtime maps keyed by Entity: Entities despawned by a Level load or by Game code
 * leave their entries behind, and Entity ids are never reused, so the maps would only grow. Kit
 * Systems call {@link pruneDespawnedEvery} once per run; it sweeps at most every
 * {@link PRUNE_EVERY_TICKS} Ticks.
 *
 * Internal to the kit.
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";

/** Ticks between two sweeps of a runtime map. */
export const PRUNE_EVERY_TICKS = 64;

/** The Tick a map was last swept (owned by the caller's runtime). */
export interface PruneClock {
  prunedTick: number;
}

/**
 * Deletes the entries of `map` whose Entity is gone, when {@link PRUNE_EVERY_TICKS} Ticks passed
 * since `clock.prunedTick` (a Tick that does not advance never sweeps twice).
 */
export function pruneDespawnedEvery(
  world: World,
  map: Map<EntityId, unknown>,
  clock: PruneClock,
  tick: number,
): void {
  if (tick - clock.prunedTick < PRUNE_EVERY_TICKS && tick >= clock.prunedTick) return;
  clock.prunedTick = tick;
  for (const id of map.keys()) if (world.get(id) === undefined) map.delete(id);
}
