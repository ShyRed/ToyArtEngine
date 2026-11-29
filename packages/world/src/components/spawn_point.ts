/**
 * `spawnPoint` (WLD-14, M04 §6.7): a named place atSpawnPoint Entities arrive at.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** "spawnPoint": a named place atSpawnPoint Entities arrive at. Uses the Entity's transform position and rotation. */
export const SpawnPoint = defineComponent("spawnPoint", {
  doc:
    "A named place where atSpawnPoint Entities (the Player) arrive when a Level loads with this Spawn Point.",
  fields: { name: field.string({ default: "default", maxLength: 32 }) },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    spawnPoint: ComponentData<typeof SpawnPoint>;
  }
}
