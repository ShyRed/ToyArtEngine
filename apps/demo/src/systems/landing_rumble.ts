/**
 * System `demo.landingRumble` (M02 contract §11.3, M03 contract §13.5): a hard landing rumbles,
 * shakes the camera and kicks up a dust puff.
 *
 * The landing squash itself needs no demo code: the engine squashes every Entity with a `squash`
 * Component on `characterLanded` (glue `engine.feelTriggers`).
 *
 * @module
 */

import { defineSystem, emitParticles } from "@toyart/engine";
import { PLAYER_HALF_HEIGHT } from "../player.ts";

/** Landings faster than this (downward, m/s) rumble. A short hop off a book lands at about 5 m/s. */
export const RUMBLE_LANDING_SPEED = 3;
/**
 * Trauma added to the camera per hard landing (0..1). engine.cameraControl decays Trauma at 3.4 per
 * second (full Trauma lasts about 300 ms, 0.2 about 60 ms) and the shake scales with Trauma² (0.2
 * gives about 6 mm of offset): a subtle bump that leaves the rumble to carry the landing. Raise it
 * (0.5 gives about 4 cm for 150 ms) for a visible shake.
 */
export const LANDING_TRAUMA = 0.2;

/**
 * postTick: on `characterLanded` of a Player Character with `speed > 3 m/s`, play the `thud`
 * Haptic Preset, add 0.2 Trauma to the camera named `camera` (clamped to 1) and emit a
 * `landingPuff` at the Player's feet.
 */
export const landingRumble = defineSystem({
  doc: "A hard landing plays the thud rumble, adds Trauma to the camera and puffs dust.",
  phase: "postTick",
  reads: ["characterLanded"],
  run(world, { events }) {
    for (const landed of events.read("characterLanded")) {
      if (landed.speed <= RUMBLE_LANDING_SPEED) continue;
      const player = landed.entity === null ? undefined : world.get(landed.entity);
      if (player?.playerInput === undefined) continue;
      world.resource("haptics").play("thud");
      const camera = world.findByName("camera")?.camera;
      if (camera !== undefined) camera.trauma = Math.min(1, camera.trauma + LANDING_TRAUMA);
      if (player.transform !== undefined) {
        const { x, y, z } = player.transform.position;
        emitParticles(world, "landingPuff", { x, y: y - PLAYER_HALF_HEIGHT, z });
      }
    }
  },
});
