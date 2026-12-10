/**
 * Resource "progress" (M02 contract §11.3, M04 §14.7): what the Player has achieved across Levels.
 *
 * Resources survive Level loads, so this is where the demo keeps state that must outlive a Level.
 * Both Level Scripts call {@link removeCollectedGears}, so a gear collected once never comes back.
 * Since M20 (§13.3) it also counts who collected each gear (`collectedBySlot`, one count per Local
 * Player) for the per-Player parts counters; the shared progress (`collected`) is unchanged. Since
 * M22 (§17) it also remembers the wind-up key of the windowsill, the demo's last pickup.
 *
 * @module
 */

import { defineResource, type Entity, type ResourceData, type World } from "@toyart/engine";

/** Gears placed in all demo Levels (the HUD's "of N"; `demo_levels_test.ts` counts the files). */
export const DEMO_GEAR_COUNT = 14;

/** What the `progress` Resource holds. */
export interface DemoProgress {
  /** The Stable IDs of every gear collected, by any Player, in any Level (the shared progress). */
  readonly collected: Set<string>;
  /** Gears collected by each Local Player (index = slot 0–3), for the per-Player counters. */
  readonly collectedBySlot: number[];
  /** True once a Player found the wind-up key on the windowsill (the end of the demo). */
  windupKeyFound: boolean;
}

/** Resource "progress": the Stable IDs of every gear collected in any Level, and who collected them. */
export const Progress = defineResource("progress", {
  doc:
    "The Stable IDs of every gear the Players collected, in any Level, each Local Player's count and whether the wind-up key was found. Survives Level loads.",
  create: (): DemoProgress => ({
    collected: new Set<string>(),
    collectedBySlot: [0, 0, 0, 0],
    windupKeyFound: false,
  }),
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
 * Despawns the gears of the current Level that `progress` already holds, and the wind-up key once
 * it was found. A Level Script (outside phases, so the despawns apply at once).
 */
export function removeCollectedGears(world: World): void {
  const progress = world.resource("progress");
  // Iterate a copy: outside phases a despawn changes the live query array at once.
  for (const gear of [...world.query({ with: ["gear"] }).entities]) {
    if (progress.collected.has(gearKey(gear))) world.despawn(gear);
  }
  // The wind-up key, once found, stays found too.
  if (!progress.windupKeyFound) return;
  for (const key of [...world.query({ with: ["windupKey"] }).entities]) world.despawn(key);
}
