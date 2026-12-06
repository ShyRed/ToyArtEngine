/**
 * The demo's adaptive music (M15 §12.2): the Game asks for a song of its Style Preset's Music
 * Style at setup, and the intensity is 0.3 at rest and 0.7 while the Player moves. Headless audio
 * plays nothing, but the facade keeps the intensity target.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { startDemo, stepUntil } from "../testing/demo_test_kit.ts";
import { MOVING_INTENSITY, REST_INTENSITY } from "./demo_music.ts";

Deno.test("the music intensity is 0.3 at rest and 0.7 while the Player moves", async () => {
  const game = await startDemo("level.tabletop");
  try {
    const music = game.audio.music;
    await stepUntil(game, () => music.intensity === REST_INTENSITY, 30, "rest intensity");
    game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 40 });
    await stepUntil(game, () => music.intensity === MOVING_INTENSITY, 30, "moving intensity");
    await stepUntil(game, () => music.intensity === REST_INTENSITY, 120, "rest again");
    assertEquals(game.world.resource("musicTime").playing, false, "headless music stays silent");
  } finally {
    game.stop();
  }
});
