/**
 * Resource "progress" (M02 contract §11.3): what the Player has achieved across Levels.
 *
 * Resources survive Level loads, so this is where the demo keeps state that must outlive a Level.
 * Each Level's setup calls {@link removeCollectedGears} so a gear collected once never comes back.
 *
 * @module
 */

import { defineResource, type ResourceData, type World } from "@toyart/engine";

/** Resource "progress": the names of every gear collected in any Level. */
export const Progress = defineResource("progress", {
  doc: "The names of every gear the Player collected, in any Level. Survives Level loads.",
  create: (): { readonly collected: Set<string> } => ({ collected: new Set<string>() }),
});

declare module "@toyart/engine" {
  interface ResourceTypes {
    progress: ResourceData<typeof Progress>;
  }
}

/**
 * Despawns the gears of the current Level whose names are in `progress.collected`. Call it from a
 * Level's `setup` (outside phases, so the despawns apply at once).
 */
export function removeCollectedGears(world: World): void {
  const collected = world.resource("progress").collected;
  // Iterate a copy: outside phases a despawn changes the live query array at once.
  for (const gear of [...world.query({ with: ["gear", "name"] }).entities]) {
    if (collected.has(gear.name.value)) world.despawn(gear);
  }
}
