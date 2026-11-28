/**
 * Plugin "demo" (M02 contract §11.3): the demo's Components, the `progress` Resource and its
 * gameplay Systems. Pass it to `createGame({ plugins: [demoPlugin] })`.
 *
 * @module
 */

import { definePlugin } from "@toyart/engine";
import { FallRespawn, Gear, Portal } from "./components.ts";
import { Progress } from "./progress.ts";
import { collectGears } from "./systems/collect_gears.ts";
import { fallRespawn } from "./systems/fall_respawn.ts";
import { landingRumble } from "./systems/landing_rumble.ts";
import { portals } from "./systems/portals.ts";

/** Plugin "demo": gear pickups, portals between Levels, landing rumble, fall respawn. */
export const demoPlugin = definePlugin({
  name: "demo",
  doc: "Windup Playroom gameplay: gears, portals, landing rumble and fall respawn.",
  components: [Gear, Portal, FallRespawn],
  resources: [Progress],
  systems: { fallRespawn, collectGears, portals, landingRumble },
});
