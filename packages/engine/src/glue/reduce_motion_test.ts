/**
 * The built-in "reduceMotion" Style Layer (M03 contract §11.7): pushed only when reduced motion is
 * preferred; it halves the feel profile's motionScale and zeroes camera shake and roll.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createGame, setLogLevel, styleChannel } from "../../mod.ts";
import { applyReducedMotion, prefersReducedMotion, REDUCE_MOTION_LAYER } from "./reduce_motion.ts";

Deno.test("no browser media query outside browsers", () => {
  assertEquals(prefersReducedMotion(), false);
});

Deno.test("applyReducedMotion pushes the reduceMotion layer only when preferred", async () => {
  const game = createGame({ headless: true });
  try {
    await game.start();
    assertEquals(applyReducedMotion(game.style, false), null);
    assertEquals(game.style.layers().length, 0);
    const layer = applyReducedMotion(game.style, true);
    assertEquals(layer?.id, REDUCE_MOTION_LAYER);
    game.step(1);
    assertEquals(game.style.vector[styleChannel("animation.motionScale")], 0.5);
    assertEquals(game.style.vector[styleChannel("camera.shakeScale")], 0);
    assertEquals(game.style.vector[styleChannel("camera.rollDeg")], 0);
    layer!.release();
    game.step(1);
    assertEquals(game.style.vector[styleChannel("animation.motionScale")], 1);
  } finally {
    game.stop();
    setLogLevel("*", "info");
  }
});
