import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { dioramaPreset, storybookPreset } from "@toyart/style";
import {
  flipYawDeg,
  flutterPitchDeg,
  foldPitchDeg,
  popInPitchDeg,
  popOutPitchDeg,
  wobblePitchDeg,
} from "./cutout_curves.ts";

const EPS = 1e-9;
const cutout = storybookPreset.animation.cutout;

Deno.test("popIn rises from -90 deg to 0 over 300 ms with an easeOutBack overshoot", () => {
  assertAlmostEquals(cutout.popS, 0.3, EPS);
  assertEquals(popInPitchDeg(cutout, 0), -90);
  assertEquals(popInPitchDeg(cutout, 0.3), 0);
  assertEquals(popInPitchDeg(cutout, 1), 0);
  let overshoot = -Infinity;
  for (let i = 1; i < 30; i++) overshoot = Math.max(overshoot, popInPitchDeg(cutout, i * 0.01));
  assert(overshoot > 0, "easeOutBack passes the upright pose before settling");
});

Deno.test("popOut tips to -90 deg over popS and stays there", () => {
  assertEquals(popOutPitchDeg(cutout, 0), 0);
  assertEquals(popOutPitchDeg(cutout, cutout.popS), -90);
  assertEquals(popOutPitchDeg(cutout, 5), -90);
});

Deno.test("flip turns 180 deg over flipS (easeInOutSine: 90 deg halfway)", () => {
  assertEquals(flipYawDeg(cutout, 0), 0);
  assertAlmostEquals(flipYawDeg(cutout, cutout.flipS / 2), 90, EPS);
  assertEquals(flipYawDeg(cutout, cutout.flipS), 180);
});

Deno.test("fold folds 90 deg over foldS and stays folded", () => {
  assertEquals(foldPitchDeg(cutout, 0), 0);
  assertEquals(foldPitchDeg(cutout, cutout.foldS), 90);
  assertEquals(foldPitchDeg(cutout, 10), 90);
});

Deno.test("flutter is flutterDeg at 6 Hz; motionScale halves it", () => {
  assertEquals(cutout.flutterHz, 6);
  // Quarter period of 6 Hz.
  assertAlmostEquals(flutterPitchDeg(cutout, 1, 1 / 24), 20, EPS);
  assertAlmostEquals(flutterPitchDeg(cutout, 1, 1 / 24 + 1 / 6), 20, EPS);
  assertAlmostEquals(flutterPitchDeg(cutout, 0.5, 1 / 24), 10, EPS);
});

Deno.test("idle wobble is ±1 deg with a 4 s period about the bottom edge", () => {
  const diorama = dioramaPreset.animation.cutout;
  assertAlmostEquals(wobblePitchDeg(diorama, 1, 1, 0), 1, EPS);
  assertAlmostEquals(wobblePitchDeg(diorama, 1, 3, 0), -1, EPS);
  assertAlmostEquals(wobblePitchDeg(diorama, 1, 5, 0), 1, EPS);
  assertAlmostEquals(wobblePitchDeg(diorama, 1, 0, 0.25), 1, EPS);
  assertAlmostEquals(wobblePitchDeg(diorama, 0.5, 1, 0), 0.5, EPS);
});
