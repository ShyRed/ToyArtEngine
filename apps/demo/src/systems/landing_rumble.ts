/**
 * System `demo.landingRumble` (M02 contract §11.3, M03 contract §13.5): a hard landing rumbles,
 * shakes the camera and kicks up a dust puff.
 *
 * The landing squash itself needs no demo code: the engine squashes every Entity with a `squash`
 * Component on `characterLanded` (glue `engine.feelTriggers`).
 *
 * @module
 */

import { defineSystem, emitParticles, type LocalPlayerSlot } from "@toyart/engine";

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
 * Haptic Preset on that Player's gamepad (`{ slot }`, M20 §13.3), add 0.2 Trauma to every camera (clamped to 1; each demo Level has one) and emit a
 * `landingPuff` at the Player's feet.
 */
export const landingRumble = defineSystem({
  doc: "A hard landing plays the thud rumble, adds Trauma to the camera and puffs dust.",
  phase: "postTick",
  reads: ["characterLanded"],
  queries: { cameras: { with: ["camera"] } },
  run(world, { events, queries }) {
    for (const landed of events.read("characterLanded")) {
      if (landed.speed <= RUMBLE_LANDING_SPEED) continue;
      const player = landed.entity === null ? undefined : world.get(landed.entity);
      if (player?.playerInput === undefined) continue;
      world.resource("haptics").play("thud", { slot: player.playerInput.slot as LocalPlayerSlot });
      const cameras = queries.cameras.entities;
      for (let i = 0; i < cameras.length; i++) {
        cameras[i].camera.trauma = Math.min(1, cameras[i].camera.trauma + LANDING_TRAUMA);
      }
      if (player.transform !== undefined) {
        const { x, y, z } = player.transform.position;
        const feet = y - (player.characterController?.height ?? 0) / 2;
        emitParticles(world, "landingPuff", { x, y: feet, z });
      }
    }
  },
});
