/**
 * The built-in "reduceMotion" Style Layer (M03 contract §11.7): it halves the feel profile's
 * motionScale and zeroes camera shake and roll while pushed. (Settings push it, §13.2.)
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createGame, setLogLevel, styleChannel } from "../../mod.ts";
import { REDUCE_MOTION_LAYER } from "./reduce_motion.ts";

Deno.test("the reduceMotion layer halves motionScale and zeroes shake and roll while pushed", async () => {
  const game = createGame({ headless: true });
  try {
    await game.start();
    const layer = game.style.push(REDUCE_MOTION_LAYER);
    game.step(1);
    assertEquals(game.style.vector[styleChannel("animation.motionScale")], 0.5);
    assertEquals(game.style.vector[styleChannel("camera.shakeScale")], 0);
    assertEquals(game.style.vector[styleChannel("camera.rollDeg")], 0);
    layer.release();
    game.step(1);
    assertEquals(game.style.vector[styleChannel("animation.motionScale")], 1);
  } finally {
    game.stop();
    setLogLevel("*", "info");
  }
});
