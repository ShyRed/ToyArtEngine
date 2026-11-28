/**
 * `atSpawnPoint` (WLD-14, M04 §6.7): the marker for Entities that Spawn Points place and portals
 * send (the Player). World never reads an input Component to decide this.
 *
 * @module
 */

import { type ComponentData, defineComponent } from "@toyart/core";

/** "atSpawnPoint": marker for Entities that Spawn Points place and portals send (the Player). */
export const AtSpawnPoint = defineComponent("atSpawnPoint", {
  doc:
    "Marker: a Level load moves this Entity to the requested Spawn Point, a levelPortal sends it on, and hot reload keeps its runtime transform.",
  fields: {},
});

declare module "@toyart/core" {
  interface ComponentTypes {
    atSpawnPoint: ComponentData<typeof AtSpawnPoint>;
  }
}
