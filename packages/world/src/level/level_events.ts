/**
 * Level events (M08 §13.1).
 *
 * @module
 */

import { defineEvent, type EventData, field } from "@toyart/core";

/** An `atSpawnPoint` Entity fell below the Level's `killPlaneY` and was moved to its spawn point. */
export const LevelFellOut = defineEvent("levelFellOut", {
  doc:
    "An atSpawnPoint Entity fell below the Level's killPlaneY and was moved to its spawn point (its transform is written; teleport physics bodies from here).",
  fields: {
    entity: field.entity(),
    spawnPoint: field.string({ maxLength: 64, doc: "Name of the spawn point it returned to." }),
  },
});

declare module "@toyart/core" {
  interface EventTypes {
    levelFellOut: EventData<typeof LevelFellOut>;
  }
}
