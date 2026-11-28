/**
 * Squash feel layers (`squash`, ANI-02, M03 contract §10.3): the airborne stretch, then one layer
 * per squash kind (only the kind in `squash.kind` applies, while it runs; rules in
 * `feel_frame.ts`).
 *
 * @module
 */

import { type ComponentTypes, springStep } from "@toyart/core";
import { type FeelFrame, type FeelLayer, positionOf, TELEPORT_DISTANCE_M } from "./feel_frame.ts";
import { SpringScratch } from "./feel_scratch.ts";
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
  squashPivot,
  type SquashState,
} from "./squash_curve.ts";

/** An airborne stretch closer to 1 than this counts as inactive (pivot falls back to `base`). */
const AIRBORNE_ACTIVE = 1e-4;

const spring = new SpringScratch();

/**
 * Airborne stretch (`squash.airborne`): vertical velocity from `transform.position.y` deltas,
 * target `rise_eff` / `fall_eff` / 1, followed by the `snappy` spring. A landing squash triggered
 * this Tick (or the previous one) resets the spring to 1, so the landing replaces the stretch at
 * once. Runs for every `squash` (it keeps `lastY` current); without `airborne` it stays at 1.
 */
export const airborneLayer: FeelLayer<"squash"> = {
  component: "squash",
  applies: () => true,
  run(_world, entity, squash, frame, pose) {
    const y = positionOf(entity).y;
    const dy = y - squash.lastY;
    squash.lastY = y;
    const vy = Math.abs(dy) > TELEPORT_DISTANCE_M ? 0 : dy / frame.dt;
    const landed = squash.kind === "land" && squash.startTick >= 0 &&
      frame.tick - squash.startTick <= 1;
    const profile = frame.profile;
    const stretch = airborneTarget(profile.squash.airborne, frame.strength, squash.amount, vy);
    spring.value = landed ? 1 : squash.airStretch;
    spring.velocity = landed ? 0 : squash.airVelocity;
    springStep(spring, squash.airborne ? stretch : 1, profile.springs.snappy, frame.dt);
    squash.airStretch = spring.value;
    squash.airVelocity = spring.velocity;
    pose.scaleY(spring.value);
    pose.centerHint = pose.centerHint || Math.abs(spring.value - 1) > AIRBORNE_ACTIVE;
  },
};

/** Seconds since the squash trigger (negative before any trigger). */
function squashTau(squash: Readonly<ComponentTypes["squash"]>, frame: FeelFrame): number {
  return squash.startTick < 0 ? -1 : (frame.tick - squash.startTick) * frame.dt;
}

/**
 * True while the squash of `kind` runs: `tau` in `[0, squashDurationS)`
 * (the durations are written out per kind; feel_system_test checks they match squashDurationS).
 */
function running(
  squash: Readonly<ComponentTypes["squash"]>,
  kind: SquashState,
  frame: FeelFrame,
): boolean {
  if (squash.kind !== kind) return false;
  // Inline, not squashTau(): this runs for every Entity with a feelPose (feel_frame.ts rule 2).
  const tau = squash.startTick < 0 ? -1 : (frame.tick - squash.startTick) * frame.dt;
  const curves = frame.profile.squash;
  switch (kind) {
    case "land":
      return tau >= 0 && tau < curves.land.squashS + curves.land.overshootS + curves.land.settleS;
    case "jump":
      return tau >= 0 && tau < curves.jump.relaxS + curves.jump.settleS;
    case "anticipate":
      return tau >= 0 && tau < curves.anticipate.durationS;
    case "impact":
      return tau >= 0 && tau < curves.impact.squashS + curves.impact.jitterS;
    case "pickup":
      return tau >= 0;
    case "none":
      return false;
  }
}

/** Landing squash, pivot base. */
export const landSquashLayer: FeelLayer<"squash"> = {
  component: "squash",
  applies: (squash, frame) => running(squash, "land", frame),
  run(_world, _entity, squash, frame, pose) {
    const tau = squashTau(squash, frame);
    const land = frame.profile.squash.land;
    pose.scaleY(landScaleY(land, frame.strength, squash.amount, squash.intensity, tau));
    pose.setSquashPivot(squashPivot("land"));
  },
};

/** Takeoff stretch, pivot center. */
export const jumpSquashLayer: FeelLayer<"squash"> = {
  component: "squash",
  applies: (squash, frame) => running(squash, "jump", frame),
  run(_world, _entity, squash, frame, pose) {
    const tau = squashTau(squash, frame);
    const jump = frame.profile.squash.jump;
    pose.scaleY(jumpScaleY(jump, frame.strength, squash.amount, squash.intensity, tau));
    pose.setSquashPivot(squashPivot("jump"));
  },
};

/** Jump anticipation: squash plus a backward lean, pivot base. */
export const anticipateSquashLayer: FeelLayer<"squash"> = {
  component: "squash",
  applies: (squash, frame) => running(squash, "anticipate", frame),
  run(_world, _entity, squash, frame, pose) {
    const tau = squashTau(squash, frame);
    const anticipate = frame.profile.squash.anticipate;
    const strength = frame.strength;
    const weight = anticipateWeight(anticipate, tau);
    pose.scaleY(anticipateScaleY(anticipate, strength, squash.amount, squash.intensity, weight));
    pose.rx += anticipateLeanDeg(anticipate, strength, squash.intensity, weight);
    pose.setSquashPivot(squashPivot("anticipate"));
  },
};

/** Hit / hurt impact, pivot center. */
export const impactSquashLayer: FeelLayer<"squash"> = {
  component: "squash",
  applies: (squash, frame) => running(squash, "impact", frame),
  run(_world, _entity, squash, frame, pose) {
    const tau = squashTau(squash, frame);
    const impact = frame.profile.squash.impact;
    pose.scaleY(impactScaleY(impact, frame.strength, squash.amount, squash.intensity, tau));
    pose.setSquashPivot(squashPivot("impact"));
  },
};

/** Collectible pickup: pop and shrink to 0 (held), never clamped, pivot center. */
export const pickupSquashLayer: FeelLayer<"squash"> = {
  component: "squash",
  applies: (squash, frame) => running(squash, "pickup", frame),
  run(_world, _entity, squash, frame, pose) {
    const tau = squashTau(squash, frame);
    const pickup = frame.profile.squash.pickup;
    const strength = frame.strength;
    pose.scaleUniform(pickupScale(pickup, strength, squash.amount, squash.intensity, tau));
    pose.py += pickupLiftM(pickup, strength, tau);
    pose.clampY = false;
    pose.setSquashPivot(squashPivot("pickup"));
  },
};
