/**
 * Plugin "demo" (M02 contract §11.3, M03 contract §13.5, M04 §14.7, M22 §17): the demo's
 * Components, the `progress` Resource and its gameplay Systems. The demo Project Definition
 * (`toyart.project.ts`) passes it to the Game.
 *
 * @module
 */

import { definePlugin } from "@toyart/engine";
import { FallRespawn, Gear, GearGate, WindupKey } from "./components.ts";
import { mouseBonk } from "./enemies/mouse_bonk.ts";
import { mousePatrol } from "./enemies/mouse_patrol.ts";
import { WindupMouse } from "./enemies/windup_mouse.ts";
import { Progress } from "./progress.ts";
import { collectGears } from "./systems/collect_gears.ts";
import { collectWindupKey } from "./systems/collect_windup_key.ts";
import { DespawnAfter, despawnAfter } from "./systems/despawn_after.ts";
import { fallRespawn } from "./systems/fall_respawn.ts";
import { footstepPuffs, Footsteps } from "./systems/footstep_puffs.ts";
import { gearGates } from "./systems/gear_gates.ts";
import { landingRumble } from "./systems/landing_rumble.ts";
import { toySounds } from "./systems/toy_sounds.ts";
import { musicIntensity, startDemoMusic } from "./systems/demo_music.ts";

/**
 * Plugin "demo": gears, gear-gated portals, wind-up mice, landing rumble, fall respawn, footsteps,
 * the toy's jump, landing and pickup sounds, adaptive music that livens up while the toy moves,
 * Player 2's movement mode (local co-op, M20) and the wind-up key that ends the demo (M22).
 */
export const demoPlugin = definePlugin({
  name: "demo",
  doc:
    "Windup Playroom gameplay: gears (burst, pickup sound and squash, delayed despawn), gear-gated portals, wind-up mice that bonk, landing rumble, fall respawn, footstep puffs, toy sounds, adaptive music, Player 2's movement mode and the wind-up key that ends the demo.",
  components: [Gear, GearGate, FallRespawn, DespawnAfter, WindupMouse, WindupKey, Footsteps],
  resources: [Progress],
  systems: {
    fallRespawn,
    gearGates,
    mousePatrol,
    mouseBonk,
    collectGears,
    collectWindupKey,
    despawnAfter,
    landingRumble,
    footstepPuffs,
    toySounds,
    musicIntensity,
  },
  setup(world) {
    startDemoMusic(world);
  },
});
