/**
 * `levelPortal` (WLD-14, M04 §6.7): a sensor that sends atSpawnPoint Entities to another Level. The
 * engine System `engine.levelPortals` turns `triggerEntered` into `level.request`.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** "levelPortal": a sensor that sends atSpawnPoint Entities to another Level. Needs a sensor collider (M02). */
export const LevelPortal = defineComponent("levelPortal", {
  doc:
    "Sends an atSpawnPoint Entity (the Player) that enters this sensor to another Level (level or codeLevel; exactly one is set).",
  fields: {
    level: field.assetId("level", {
      dependency: false,
      doc:
        "The target Level's Asset ID (a link: checked by the importer, never preloaded with this Level).",
    }),
    codeLevel: field.string({
      maxLength: 64,
      doc: "Name of a code Level in createGame({ levels }), when the target is code.",
    }),
    spawnPoint: field.string({ default: "default", maxLength: 32 }),
    transition: field.enum(["cut", "fade"], { default: "fade" }),
    fadeS: field.number({ default: 0.35, min: 0, max: 3, unit: "s" }),
    enabled: field.boolean({ default: true, doc: "Game code toggles it (the demo's gear gate)." }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    levelPortal: ComponentData<typeof LevelPortal>;
  }
}
