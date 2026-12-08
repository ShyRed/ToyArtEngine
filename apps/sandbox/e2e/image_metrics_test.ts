/**
 * The image numbers of the M18 e2e tests: mean OKLab ΔE, mean lightness, and the onset rule the
 * flash limiter e2e applies to captures (rise ≥ 0.15 within 0.25 s, one count per bright phase,
 * the most onsets in any one-second window).
 *
 * @module
 */

import { assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { solidImage } from "../../../tools/visual/rgba_image.ts";
import {
  type LightnessSample,
  maxOnsetsPerSecond,
  meanDeltaE,
  meanLightness,
  onsetTimes,
} from "./image_metrics.ts";

Deno.test("meanDeltaE is 0 for equal images and about 1 between black and white", () => {
  const black = solidImage(4, 4, [0, 0, 0]);
  const white = solidImage(4, 4, [255, 255, 255]);
  assertEquals(meanDeltaE(black, black), 0);
  assertAlmostEquals(meanDeltaE(black, white), 1, 0.01);
  assertThrows(() => meanDeltaE(black, solidImage(2, 2, [0, 0, 0])), Error, "size");
  assertAlmostEquals(meanLightness(white), 1, 0.01);
});

/** A square wave of `hz` between `low` and `high` lightness, sampled at 60 Hz for `seconds`. */
function square(hz: number, low: number, high: number, seconds: number): LightnessSample[] {
  const samples: LightnessSample[] = [];
  for (let i = 0; i < seconds * 60; i++) {
    const timeS = i / 60;
    samples.push({ timeS, lightness: Math.floor(timeS * hz * 2) % 2 === 1 ? high : low });
  }
  return samples;
}

Deno.test("onsetTimes counts each bright phase once; maxOnsetsPerSecond takes the busiest second", () => {
  assertEquals(maxOnsetsPerSecond(onsetTimes(square(10, 0.2, 0.9, 2))), 10);
  assertEquals(maxOnsetsPerSecond(onsetTimes(square(2, 0.2, 0.9, 2))), 2);
  assertEquals(onsetTimes(square(10, 0.5, 0.6, 2)), [], "a rise below 0.15 is no onset");
  const slow: LightnessSample[] = Array.from({ length: 120 }, (_, i) => ({
    timeS: i / 60,
    lightness: 0.2 + i * 0.004, // +0.06 per 0.25 s
  }));
  assertEquals(onsetTimes(slow), [], "a slow ramp is no onset");
  assertEquals(maxOnsetsPerSecond([0, 0.3, 0.6, 0.9, 1.2]), 4);
  assertEquals(maxOnsetsPerSecond([]), 0);
});
