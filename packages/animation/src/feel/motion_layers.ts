/**
 * Movement-driven feel layers (M03 contract §10.3): toy locomotion (hop, waddle, roll; one layer
 * per style), lean, jiggle and follow-through (rules in `feel_frame.ts`).
 *
 * The toy locomotion layers contribute nothing on an Entity with an `animator` (M04 §13.5): its
 * clips already step, so a hop would double the walk cycle. The `toyLocomotion` runtime fields then
 * keep their values, TAE5011 is logged once per Entity, and removing the `animator` re-enables the
 * layer.
 *
 * @module
 */

import {
  type ComponentTypes,
  type Entity,
  type EntityId,
  getLogger,
  springStep,
  type World,
} from "@toyart/core";
import { animationErrors } from "../animation_errors.ts";
import {
  type FeelFrame,
  type FeelLayer,
  measuredAcceleration,
  measuredVelocity,
  measureMotion,
  positionOf,
  rotationOf,
  TELEPORT_DISTANCE_M,
} from "./feel_frame.ts";
import { SpringScratch, Vec2Scratch, Vec3Scratch } from "./feel_scratch.ts";
import { groundTiltToLocal, worldToLocal } from "./local_frame.ts";
import {
  hopContactScaleY,
  hopLiftM,
  locomotionAmplitude,
  rollAngleDeg,
  stepPhaseDelta,
  waddleRollDeg,
  wrap,
} from "./locomotion_curve.ts";
import {
  followThroughTarget,
  jiggleKick,
  jiggleScaleY,
  leanTarget,
  springStep2,
} from "./spring_motion.ts";

/** The horizontal move of one Tick (filled by {@link measureStride}). */
class Stride {
  /** World move (m), y = 0. */
  readonly move = new Vec3Scratch();
  /** Horizontal distance (m; 0 for a teleport). */
  distance = 0;
  /** Horizontal speed (m/s). */
  speed = 0;
}

const stride = new Stride();
const local = new Vec3Scratch();
const target = new Vec2Scratch();
const spring = new SpringScratch();

const log = getLogger("animation");
/** Entities that logged TAE5011, per World. */
const reportedAnimators = new WeakMap<World, Set<EntityId>>();

/**
 * True when the toy locomotion layer must skip `entity` because it has an `animator`; logs TAE5011
 * the first time per Entity.
 */
function skippedForAnimator(world: World, entity: Entity): boolean {
  if (entity.animator === undefined) return false;
  let reported = reportedAnimators.get(world);
  if (reported === undefined) {
    reported = new Set();
    reportedAnimators.set(world, reported);
  }
  if (!reported.has(entity.id)) {
    reported.add(entity.id);
    log.warn(animationErrors.animatorWithToyLocomotion({ entity: entity.id }));
  }
  return true;
}

/** Fills {@link stride} from `toyLocomotion.lastPosition` and stores the new position. */
function measureStride(
  locomotion: ComponentTypes["toyLocomotion"],
  entity: Entity,
  frame: FeelFrame,
): void {
  const position = positionOf(entity);
  const last = locomotion.lastPosition;
  const move = stride.move;
  move.x = position.x - last.x;
  move.y = 0;
  move.z = position.z - last.z;
  const moved = Math.sqrt(move.x * move.x + move.z * move.z);
  stride.distance = moved > TELEPORT_DISTANCE_M ? 0 : moved;
  stride.speed = stride.distance / frame.dt;
  last.x = position.x;
  last.y = position.y;
  last.z = position.z;
}

/** Advances the step phase (one step per phase unit) from {@link stride}. */
function advanceStep(locomotion: ComponentTypes["toyLocomotion"], frame: FeelFrame): void {
  const profile = frame.profile.locomotion;
  const stepHz = locomotion.stepHz > 0 ? locomotion.stepHz : profile.stepHz;
  const step = stepPhaseDelta(stepHz, stride.speed, profile.fullSpeed, frame.dt);
  locomotion.phase = wrap(locomotion.phase + step, 1);
}

/** Hop-walk: lift `hopHeight_eff · |sin(π·phase)|` plus the 0.95 contact squash. */
export const hopLayer: FeelLayer<"toyLocomotion"> = {
  component: "toyLocomotion",
  applies: (locomotion) => locomotion.style === "hop",
  run(world, entity, locomotion, frame, pose) {
    if (skippedForAnimator(world, entity)) return;
    measureStride(locomotion, entity, frame);
    advanceStep(locomotion, frame);
    const amplitude = locomotionAmplitude(stride.speed);
    const strength = frame.strength;
    const amount = locomotion.amount;
    const height = frame.profile.locomotion.hopHeight * strength * amount;
    pose.py += hopLiftM(height, locomotion.phase, amplitude);
    pose.scaleY(hopContactScaleY(strength, amount, locomotion.phase, amplitude));
  },
};

/** Waddle: a roll of `waddleDeg_eff · sin(2π·phase)`. */
export const waddleLayer: FeelLayer<"toyLocomotion"> = {
  component: "toyLocomotion",
  applies: (locomotion) => locomotion.style === "waddle",
  run(world, entity, locomotion, frame, pose) {
    if (skippedForAnimator(world, entity)) return;
    measureStride(locomotion, entity, frame);
    advanceStep(locomotion, frame);
    const amplitude = locomotionAmplitude(stride.speed);
    const degrees = frame.profile.locomotion.waddleDeg * frame.strength * locomotion.amount;
    pose.rz += waddleRollDeg(degrees, locomotion.phase, amplitude);
  },
};

/**
 * Roll: the distance travelled along the facing (−Z local) turns the toy about its side axis
 * (`up × facing` = −X) by `distance / radius`; the angle accumulates in `toyLocomotion.phase`.
 */
export const rollLayer: FeelLayer<"toyLocomotion"> = {
  component: "toyLocomotion",
  applies: (locomotion) => locomotion.style === "roll",
  run(world, entity, locomotion, frame, pose) {
    if (skippedForAnimator(world, entity)) return;
    measureStride(locomotion, entity, frame);
    worldToLocal(local, rotationOf(entity), stride.move);
    const moved = Math.sqrt(local.x * local.x + local.z * local.z);
    const forward = moved > 0 ? -local.z * (stride.distance / moved) : 0;
    const angle = rollAngleDeg(
      forward,
      locomotion.radius,
      frame.profile.locomotion.rollDegPerMeter,
    );
    locomotion.phase = wrap(locomotion.phase + angle, 360);
    pose.rx -= locomotion.phase;
  },
};

/** Adds the local tilt in `local` to the pose rotation. */
function addLocalTilt(pose: { rx: number; ry: number; rz: number }): void {
  pose.rx += local.x;
  pose.ry += local.y;
  pose.rz += local.z;
}

/** Lean into horizontal movement, back on skids: a sprung ground tilt, converted to local Euler. */
export const leanLayer: FeelLayer<"lean"> = {
  component: "lean",
  applies: () => true,
  run(_world, entity, lean, frame, pose) {
    const profile = frame.profile;
    measureMotion(positionOf(entity), lean.lastPosition, lean.lastVelocity, frame);
    const maxDeg = (lean.maxDeg > 0 ? lean.maxDeg : profile.lean.runDeg) * frame.strength;
    const skidDeg = profile.lean.skidDeg * frame.strength;
    const fullSpeed = profile.locomotion.fullSpeed;
    leanTarget(target, measuredVelocity, measuredAcceleration, maxDeg, skidDeg, fullSpeed);
    springStep2(lean.angleDeg, lean.velocityDeg, target, profile.lean.spring, frame);
    groundTiltToLocal(local, rotationOf(entity), lean.angleDeg);
    addLocalTilt(pose);
  },
};

/** Jiggle: a spring on the vertical scale, kicked by vertical acceleration. */
export const jiggleLayer: FeelLayer<"jiggle"> = {
  component: "jiggle",
  applies: () => true,
  run(_world, entity, jiggle, frame, pose) {
    const dt = frame.dt;
    const y = positionOf(entity).y;
    const dy = y - jiggle.lastY;
    const vy = Math.abs(dy) > TELEPORT_DISTANCE_M ? 0 : dy / dt;
    jiggle.lastY = y;
    jiggle.velocity += jiggleKick(vy - jiggle.lastVelocityY, dt);
    jiggle.lastVelocityY = vy;
    spring.value = jiggle.value;
    spring.velocity = jiggle.velocity;
    springStep(spring, 0, frame.profile.springs[jiggle.spring], dt);
    jiggle.value = spring.value;
    jiggle.velocity = spring.velocity;
    pose.scaleY(jiggleScaleY(spring.value, jiggle.amount, frame.strength));
  },
};

/** Follow-through: the part tilts back against its parent's horizontal acceleration on a spring. */
export const followThroughLayer: FeelLayer<"followThrough"> = {
  component: "followThrough",
  applies: () => true,
  run(world, entity, follow, frame, pose) {
    const parentId = entity.parent?.entity ?? null;
    const driver = (parentId === null ? undefined : world.get(parentId)) ?? entity;
    const last = follow.lastParentPosition;
    measureMotion(positionOf(driver), last, follow.lastParentVelocity, frame);
    followThroughTarget(target, measuredAcceleration, follow.maxDeg, frame.strength);
    const params = frame.profile.springs[follow.spring];
    springStep2(follow.angleDeg, follow.velocityDeg, target, params, frame);
    groundTiltToLocal(local, rotationOf(entity), follow.angleDeg);
    addLocalTilt(pose);
  },
};
