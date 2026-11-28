/**
 * Plugin "demo" (M02 contract §11.3, M03 contract §13.5): the demo's Components, the `progress`
 * Resource and its gameplay Systems. Pass it to `createGame({ plugins: [demoPlugin] })`.
 *
 * @module
 */

import { definePlugin } from "@toyart/engine";
import { FallRespawn, Gear, Portal } from "./components.ts";
import { Progress } from "./progress.ts";
import { collectGears } from "./systems/collect_gears.ts";
import { DespawnAfter, despawnAfter } from "./systems/despawn_after.ts";
import { fallRespawn } from "./systems/fall_respawn.ts";
import { landingRumble } from "./systems/landing_rumble.ts";
import { portals } from "./systems/portals.ts";

/** Plugin "demo": gear pickups, portals between Levels, landing rumble, fall respawn. */
export const demoPlugin = definePlugin({
  name: "demo",
  doc:
    "Windup Playroom gameplay: gears (burst, pickup squash, delayed despawn), portals, landing rumble and fall respawn.",
  components: [Gear, Portal, FallRespawn, DespawnAfter],
  resources: [Progress],
  systems: { fallRespawn, collectGears, despawnAfter, portals, landingRumble },
});
