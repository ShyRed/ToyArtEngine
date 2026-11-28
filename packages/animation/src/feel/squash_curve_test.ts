import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { dioramaPreset, storybookPreset } from "@toyart/style";
import { FeelPoseAccumulator } from "./feel_pose_accumulator.ts";
import {
  airborneTarget,
  anticipateLeanDeg,
  anticipateScaleY,
  anticipateWeight,
  impactScaleY,
  jumpScaleY,
  landScaleY,
  pickupLiftM,
  pickupScale,
  squashDurationS,
  squashPivot,
} from "./squash_curve.ts";

const diorama = dioramaPreset.animation;
const storybook = storybookPreset.animation;
const E_DIORAMA = diorama.exaggeration * diorama.motionScale;
const E_STORYBOOK = storybook.exaggeration * storybook.motionScale;
const EPS = 1e-9;

Deno.test("land keyframes: Diorama 0.82 -> 1.048 -> 1, Storybook 0.70 -> 1.08 -> 1 over 0.23 s", () => {
  for (
    const [land, strength, low, high] of [
      [diorama.squash.land, E_DIORAMA, 0.82, 1.048],
      [storybook.squash.land, E_STORYBOOK, 0.7, 1.08],
    ] as const
  ) {
    assertEquals(landScaleY(land, strength, 1, 1, 0), 1);
    assertAlmostEquals(landScaleY(land, strength, 1, 1, land.squashS), low, EPS);
    assertAlmostEquals(
      landScaleY(land, strength, 1, 1, land.squashS + land.overshootS),
      high,
      EPS,
    );
    const end = land.squashS + land.overshootS + land.settleS;
    assertAlmostEquals(end, 0.23, EPS);
    assertAlmostEquals(landScaleY(land, strength, 1, 1, end), 1, EPS);
    // Squashing phase is monotonic down (easeOutQuad), the minimum is the keyframe.
    assert(landScaleY(land, strength, 1, 1, land.squashS / 2) > low);
  }
});

Deno.test("land intensity scales the squash and overshoot (k = 0.5 halves them)", () => {
  const land = diorama.squash.land;
  assertAlmostEquals(landScaleY(land, E_DIORAMA, 1, 0.5, land.squashS), 1 - 0.18 * 0.5, EPS);
  assertAlmostEquals(
    landScaleY(land, E_DIORAMA, 1, 0.5, land.squashS + land.overshootS),
    1 + 0.048 * 0.5,
    EPS,
  );
  // The per-Entity amount multiplies too (bigger toys squash less).
  assertAlmostEquals(landScaleY(land, E_DIORAMA, 0.5, 1, land.squashS), 1 - 0.09, EPS);
});

Deno.test("jump: stretch at takeoff, relax after relaxS, rest after relaxS + settleS", () => {
  const jump = storybook.squash.jump;
  assertAlmostEquals(jumpScaleY(jump, E_STORYBOOK, 1, 1, 0), 1.25, EPS);
  assertAlmostEquals(jumpScaleY(jump, E_STORYBOOK, 1, 1, jump.relaxS), 1.08, EPS);
  assertAlmostEquals(jumpScaleY(jump, E_STORYBOOK, 1, 1, jump.relaxS + jump.settleS), 1, EPS);
  assertAlmostEquals(jumpScaleY(diorama.squash.jump, E_DIORAMA, 1, 1, 0), 1.15, EPS);
});

Deno.test("anticipation squashes and leans back 5 degrees x E at mid-duration", () => {
  const anticipate = diorama.squash.anticipate;
  const mid = anticipate.durationS / 2;
  const peak = anticipateWeight(anticipate, mid);
  assertAlmostEquals(peak, 1, EPS);
  assertAlmostEquals(anticipateScaleY(anticipate, E_DIORAMA, 1, 1, peak), 1 - 0.2 * 0.6, EPS);
  assertAlmostEquals(anticipateLeanDeg(anticipate, E_DIORAMA, 1, peak), 5 * 0.6, EPS);
  const storyAnticipate = storybook.squash.anticipate;
  const storyPeak = anticipateWeight(storyAnticipate, storyAnticipate.durationS / 2);
  assertAlmostEquals(anticipateLeanDeg(storyAnticipate, E_STORYBOOK, 1, storyPeak), 5, EPS);
  // The weight rises and falls back to 0 over durationS.
  assertEquals(anticipateWeight(anticipate, 0), 0);
  assertEquals(anticipateWeight(anticipate, anticipate.durationS), 0);
  assert(anticipateWeight(anticipate, mid / 2) > 0 && anticipateWeight(anticipate, mid / 2) < 1);
  assertEquals(anticipateScaleY(anticipate, E_DIORAMA, 1, 1, 0), 1);
});

Deno.test("impact: squash to amount, then decaying jitters, rest after jitterS", () => {
  const impact = storybook.squash.impact;
  assertAlmostEquals(impactScaleY(impact, E_STORYBOOK, 1, 1, impact.squashS), 0.7, EPS);
  // cos(2π · 3 · u) is -1 at u = 1/6: the jitter overshoots above 1.
  const overshoot = impactScaleY(impact, E_STORYBOOK, 1, 1, impact.squashS + impact.jitterS / 6);
  assert(overshoot > 1, `jitter should overshoot, got ${overshoot}`);
  assertEquals(impactScaleY(impact, E_STORYBOOK, 1, 1, impact.squashS + impact.jitterS), 1);
});

Deno.test("pickup: uniform pop to scale with +0.3 m x E, then shrinks to 0 and stays 0", () => {
  const pickup = storybook.squash.pickup;
  assertAlmostEquals(pickupScale(pickup, E_STORYBOOK, 1, 1, pickup.upS), 1.3, EPS);
  assertAlmostEquals(pickupLiftM(pickup, E_STORYBOOK, pickup.upS), 0.3, EPS);
  assertAlmostEquals(pickupLiftM(diorama.squash.pickup, E_DIORAMA, 1), 0.18, EPS);
  assertEquals(pickupScale(pickup, E_STORYBOOK, 1, 1, pickup.upS + pickup.shrinkS), 0);
  assertEquals(pickupScale(pickup, E_STORYBOOK, 1, 1, 10), 0);
  assertEquals(squashDurationS("pickup", storybook.squash), Infinity);
});

Deno.test("pivots: land and anticipate at the base, jump, impact and pickup at the center", () => {
  assertEquals(squashPivot("land"), "base");
  assertEquals(squashPivot("anticipate"), "base");
  assertEquals(squashPivot("jump"), "center");
  assertEquals(squashPivot("impact"), "center");
  assertEquals(squashPivot("pickup"), "center");
});

Deno.test("airborne target: rise above +1 m/s, fall below -2 m/s, else 1", () => {
  const air = storybook.squash.airborne;
  assertAlmostEquals(airborneTarget(air, E_STORYBOOK, 1, 3), 1.08, EPS);
  assertAlmostEquals(airborneTarget(air, E_STORYBOOK, 1, -5), 1.1, EPS);
  assertEquals(airborneTarget(air, E_STORYBOOK, 1, 0.5), 1);
  assertEquals(airborneTarget(air, E_STORYBOOK, 1, -1.5), 1);
  assertAlmostEquals(airborneTarget(diorama.squash.airborne, E_DIORAMA, 1, -5), 1.06, EPS);
});

Deno.test("volume preservation: a Y scale s gives (1/√s, s, 1/√s)", () => {
  const pose = new FeelPoseAccumulator();
  pose.scaleY(0.7);
  assertAlmostEquals(pose.sx, 1 / Math.sqrt(0.7), EPS);
  assertAlmostEquals(pose.sz, 1 / Math.sqrt(0.7), EPS);
  assertAlmostEquals(pose.sx * pose.sy * pose.sz, 1, EPS);
});

Deno.test("the final Y scale is clamped to squashClamp keeping the volume; pickup is never clamped", () => {
  const pose = new FeelPoseAccumulator();
  pose.scaleY(0.7);
  pose.clamp(0.8, 1.2);
  assertAlmostEquals(pose.sy, 0.8, EPS);
  assertAlmostEquals(pose.sx * pose.sy * pose.sz, 1, EPS);
  pose.reset();
  pose.scaleUniform(1.3);
  pose.clampY = false;
  pose.clamp(0.8, 1.2);
  assertEquals(pose.sy, 1.3);
});
