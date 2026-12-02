import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, SeededRandom } from "@toyart/core";
import {
  instanceVariation,
  jitterGain,
  jitterPitch,
  jitterScale,
  jitterTint,
  jitterYaw,
  pickVariant,
  VARIATION_DEFAULTS,
} from "./variation.ts";

const SAMPLES = 2000;

Deno.test("jitterScale stays within base × (1 ± amount)", () => {
  const random = new SeededRandom(1);
  for (let i = 0; i < SAMPLES; i++) {
    const value = jitterScale(random, 2, 0.25);
    assert(value >= 1.5 && value <= 2.5, String(value));
  }
  assertEquals(jitterScale(new SeededRandom(1), 3, 0), 3);
});

Deno.test("jitterYaw stays within ±maxDegrees and defaults to a full turn", () => {
  const random = new SeededRandom(2);
  let maxAbs = 0;
  for (let i = 0; i < SAMPLES; i++) {
    const narrow = jitterYaw(random, 10);
    assert(Math.abs(narrow) <= (10 * Math.PI) / 180);
    maxAbs = Math.max(maxAbs, Math.abs(jitterYaw(random)));
  }
  assert(maxAbs <= Math.PI && maxAbs > 3, String(maxAbs));
});

Deno.test("jitterTint stays within the given lightness and hue", () => {
  const random = new SeededRandom(3);
  for (let i = 0; i < SAMPLES; i++) {
    const tint = jitterTint(random, 0.05);
    assert(Math.abs(tint.dL) <= 0.05);
    assert(Math.abs(tint.dHue) <= 4);
  }
});

Deno.test("jitterPitch and jitterGain map semitones and decibels to factors", () => {
  const random = new SeededRandom(4);
  for (let i = 0; i < SAMPLES; i++) {
    const pitch = jitterPitch(random, 12);
    assert(pitch >= 0.5 && pitch <= 2, String(pitch));
    const gain = jitterGain(random, 6);
    assert(gain >= 10 ** (-6 / 20) && gain <= 10 ** (6 / 20), String(gain));
  }
  assertEquals(jitterPitch(new SeededRandom(1), 0), 1);
  assertEquals(jitterGain(new SeededRandom(1), 0), 1);
});

Deno.test("pickVariant is deterministic, honours weights and refuses an empty list", () => {
  const variants = ["a", "b", "c"];
  assertEquals(pickVariant(9, variants), pickVariant(9, variants));
  for (let seed = 0; seed < 100; seed++) {
    assertEquals(pickVariant(seed, variants, [0, 1, 0]), "b");
  }
  const seen = new Set<string>();
  for (let seed = 0; seed < 100; seed++) seen.add(pickVariant(seed, variants));
  assertEquals(seen.size, 3);
  const error = assertThrows(() => pickVariant(1, []));
  assert(isToyArtError(error) && error.code === "TAE7902");
  const mismatch = assertThrows(() => pickVariant(1, variants, [1]));
  assert(isToyArtError(mismatch) && mismatch.code === "TAE7902");
});

Deno.test("instanceVariation is deterministic per seed and uses the defaults", () => {
  assertEquals(instanceVariation(42), instanceVariation(42));
  let minScale = Infinity;
  let maxScale = -Infinity;
  for (let seed = 0; seed < SAMPLES; seed++) {
    const variation = instanceVariation(seed);
    minScale = Math.min(minScale, variation.scale);
    maxScale = Math.max(maxScale, variation.scale);
    assert(Math.abs(variation.tint.dL) <= VARIATION_DEFAULTS.lightness);
    assert(Math.abs(variation.tint.dHue) <= VARIATION_DEFAULTS.hueDegrees);
  }
  assert(minScale >= 0.85 && maxScale <= 1.15);
  const still = instanceVariation(7, { yawDegrees: 0, scale: 0, lightness: 0, hueDegrees: 0 });
  assertAlmostEquals(still.yaw, 0);
  assertEquals(still.scale, 1);
  assertAlmostEquals(still.tint.dL, 0);
});
