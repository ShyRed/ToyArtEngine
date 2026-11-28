/**
 * Resource "progress" (M02 contract §11.3, M04 §14.7): what the Player has achieved across Levels.
 *
 * Resources survive Level loads, so this is where the demo keeps state that must outlive a Level.
 * Both Level Scripts call {@link removeCollectedGears}, so a gear collected once never comes back.
 *
 * @module
 */

import { defineResource, type Entity, type ResourceData, type World } from "@toyart/engine";

/** Gears placed in all demo Levels (the HUD's "of N"; `demo_levels_test.ts` counts the files). */
export const DEMO_GEAR_COUNT = 11;

/** Resource "progress": the Stable IDs of every gear collected in any Level. */
export const Progress = defineResource("progress", {
  doc: "The Stable IDs of every gear the Player collected, in any Level. Survives Level loads.",
  create: (): { readonly collected: Set<string> } => ({ collected: new Set<string>() }),
});

declare module "@toyart/engine" {
  interface ResourceTypes {
    progress: ResourceData<typeof Progress>;
  }
}

/**
 * The key progress remembers a gear by: its Stable ID (the Level entry id, unique across the demo's
 * Levels), or `entity:<EntityId>` for a gear spawned by code without one. That fallback only
 * holds within one Level: EntityIds are reused after a despawn, so cross-Level progress needs a
 * Stable ID (every committed demo gear has one).
 */
export function gearKey(gear: Entity): string {
  return gear.uid?.value ?? `entity:${gear.id}`;
}

/**
 * Despawns the gears of the current Level that `progress` already holds. A Level Script (outside
 * phases, so the despawns apply at once).
 */
export function removeCollectedGears(world: World): void {
  const collected = world.resource("progress").collected;
  // Iterate a copy: outside phases a despawn changes the live query array at once.
  for (const gear of [...world.query({ with: ["gear"] }).entities]) {
    if (collected.has(gearKey(gear))) world.despawn(gear);
  }
}
