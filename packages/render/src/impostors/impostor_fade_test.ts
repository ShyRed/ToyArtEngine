import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { qualitySettings } from "../quality.ts";
import {
  IMPOSTOR_WARM_UP_FADE,
  impostorCardCovers,
  impostorDither,
  ImpostorDraw,
  impostorDraw,
  impostorFade,
  impostorFrameFade,
  impostorMeshCovers,
  impostorStartM,
} from "./impostor_fade.ts";
import { IMPOSTOR_FADE_M } from "./impostor_types.ts";

Deno.test("impostorFade: 0 before the start, linear over IMPOSTOR_FADE_M, 1 beyond", () => {
  const start = impostorStartM(qualitySettings("high"));
  assertEquals(impostorFade(start - 1, start), 0);
  assertEquals(impostorFade(start, start), 0);
  assertAlmostEquals(impostorFade(start + IMPOSTOR_FADE_M / 4, start), 0.25, 1e-9);
  assertEquals(impostorFade(start + IMPOSTOR_FADE_M, start), 1);
  assertEquals(impostorFade(start + 100, start), 1);
  assertEquals(IMPOSTOR_FADE_M, 4);
});

Deno.test("impostorDraw: mesh only, both inside the band, card only", () => {
  assertEquals(impostorDraw(0), ImpostorDraw.mesh);
  assertEquals(impostorDraw(0.5), ImpostorDraw.both);
  assertEquals(impostorDraw(1), ImpostorDraw.card);
});

Deno.test("the mesh and card dithers are complementary: every pixel is covered exactly once", () => {
  for (let step = 0; step <= 40; step++) {
    const fade = step / 40;
    let cardPixels = 0;
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        const dither = impostorDither(x, y);
        assert(dither >= 0 && dither < 1);
        const card = impostorCardCovers(dither, fade);
        assert(card !== impostorMeshCovers(dither, fade), `fade ${fade} at ${x},${y}`);
        if (card) cardPixels++;
      }
    }
    // The covered share follows the fade in 1/16 steps: no pop at either end.
    assert(Math.abs(cardPixels / 16 - fade) <= 1 / 16 + 1e-9, `fade ${fade}: ${cardPixels}`);
  }
});

Deno.test("the fade's coverage never jumps by more than one dither level per 0.25 m", () => {
  const start = 30;
  let previous = 0;
  for (let d = start; d <= start + IMPOSTOR_FADE_M; d += 0.25) {
    const fade = impostorFade(d, start);
    let cardPixels = 0;
    for (let i = 0; i < 16; i++) {
      if (impostorCardCovers(impostorDither(i & 3, i >> 2), fade)) cardPixels++;
    }
    assert(cardPixels - previous <= 1, `${d} m: ${previous} → ${cardPixels}`);
    previous = cardPixels;
  }
  assertEquals(previous, 16);
});

Deno.test("in the warm-up's hidden Frames every instance draws card and mesh, near or far", () => {
  for (const distance of [0, 10, 35, 1000]) {
    assertEquals(impostorFrameFade(distance, 35, true), IMPOSTOR_WARM_UP_FADE);
    assertEquals(impostorDraw(impostorFrameFade(distance, 35, true)), ImpostorDraw.both);
    assertEquals(impostorFrameFade(distance, 35, false), impostorFade(distance, 35));
  }
});
