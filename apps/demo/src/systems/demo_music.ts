/**
 * The demo's adaptive music (M15 §12.2): Plugin setup starts a song of the active Style Preset's
 * Music Style (`game.audio.music.playStyle()` with no style), and System `demo.musicIntensity`
 * raises the intensity while the Player moves, so more Music Layers join on the next bar.
 *
 * Music is cosmetic: a headless Game or a page before its first click plays nothing, and gameplay
 * never reads it. Public API only.
 *
 * @module
 */

import { defineSystem, type World } from "@toyart/engine";

/** Intensity while the Player stands still. */
export const REST_INTENSITY = 0.3;
/** Intensity while the Player moves. */
export const MOVING_INTENSITY = 0.7;
/** Horizontal speed above which the Player counts as moving, m/s. */
export const MOVING_SPEED = 0.5;

/** Plugin setup: plays a song of the Audio Feel's Music Style at rest intensity. */
export function startDemoMusic(world: World): void {
  const music = world.resource("audio").music;
  music.intensity = REST_INTENSITY;
  music.playStyle();
}

/** preRender: the intensity target follows whether a Player Character moves. */
export const musicIntensity = defineSystem({
  doc: "Sets the music intensity to 0.7 while the Player moves and 0.3 at rest.",
  phase: "preRender",
  queries: { players: { with: ["playerInput", "characterState"] } },
  run(world, { queries }) {
    let moving = false;
    for (const player of queries.players.entities) {
      const { x, z } = player.characterState.velocity;
      if (x * x + z * z > MOVING_SPEED * MOVING_SPEED) moving = true;
    }
    const target = moving ? MOVING_INTENSITY : REST_INTENSITY;
    const music = world.resource("audio").music;
    if (music.intensity !== target) music.intensity = target;
  },
});
