/**
 * System `demo.toySounds` (M14 §17.2): the wind-up toy sounds like a toy. Its jumps and landings
 * play the active Style Preset's `feel.jump` and `feel.land` roles at the Player through
 * `game.audio` (the `audio` Resource); the gear pickup (`collect_gears.ts`) plays `feel.pickup`.
 *
 * Feel roles, not fixed SFX Presets: a Storybook level lands with a pop, a Diorama level with a
 * felt thump, without a line of code here (Audio Feel, STY-11). Audio is cosmetic: a headless Game
 * or a page before its first click plays nothing, and gameplay never waits on a sound.
 *
 * @module
 */

import { defineSystem } from "@toyart/engine";

/** Landing speed (downward, m/s) at which a landing plays at full volume; slower ones are softer. */
export const LOUD_LANDING_SPEED = 8;
/** How much softer the gentlest landing is than a {@link LOUD_LANDING_SPEED} one, dB. */
export const SOFT_LANDING_DB = 12;

/** Volume of a landing at `speed` m/s: −12 dB for a step down, 0 dB from 8 m/s. */
export function landingVolumeDb(speed: number): number {
  const t = Math.min(1, Math.max(0, speed / LOUD_LANDING_SPEED));
  return SOFT_LANDING_DB * (t - 1);
}

/**
 * postTick: on `characterJumped` of a Player Character play `feel.jump` at it; on
 * `characterLanded` play `feel.land` at it, softer for slow landings.
 */
export const toySounds = defineSystem({
  doc: "The Player's jumps and landings play the Style Preset's feel.jump and feel.land sounds.",
  phase: "postTick",
  reads: ["characterJumped", "characterLanded"],
  run(world, { events }) {
    for (const jumped of events.read("characterJumped")) {
      const player = jumped.entity === null ? undefined : world.get(jumped.entity);
      if (player?.playerInput === undefined) continue;
      world.resource("audio").play("feel.jump", { entity: player });
    }
    for (const landed of events.read("characterLanded")) {
      const player = landed.entity === null ? undefined : world.get(landed.entity);
      if (player?.playerInput === undefined) continue;
      world.resource("audio").play("feel.land", {
        entity: player,
        volumeDb: landingVolumeDb(landed.speed),
      });
    }
  },
});
