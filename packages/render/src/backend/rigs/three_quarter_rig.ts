/**
 * Three-quarter Camera Rig (REN-04): the M01 rig, moved here unchanged. `rig: "auto"` uses it for
 * the `full3d` and `topDown` Perspectives, and it renders the default pose when no camera is used.
 *
 * Numbers come from the Frame's `camera.*` style channels (`frame.cameraStyle`, M03 §11.3).
 *
 * 1. The aim goal is the followed point plus `camera.targetHeight`.
 * 2. A ground-plane dead zone (camera-relative width × depth) keeps the focus still while the
 *    followed point moves inside it; a look-ahead offset (`lookAhead` meters in the move direction,
 *    smoothed over 0.4 s) leads the view.
 * 3. A spring (`camera.follow`) moves the aim toward focus + look-ahead.
 * 4. The pose sits `camera.distance × zoom` back along `camera.pitchDeg` (+ the camera Entity's
 *    `pitchDeg`, M02) at `camera.yawDeg + yawDeg`; FOV, clip planes and roll come from the
 *    `camera` channels too.
 * 5. With a Group Camera (M20 §8.4) the followed point is the smoothed group centre and
 *    `frame.groupDistance` replaces `camera.distance × zoom`.
 *
 * @module
 */

import { damp, degToRad, springStep, type Vec3, vec3 } from "@toyart/core";
import { followPose } from "../../camera/follow_pose.ts";
import {
  type CameraRigBehaviour,
  copySprings,
  createSprings,
  limitPitch,
  MAX_SPRING_STEP,
  type RigFrame,
  type RigPose,
} from "./rig_types.ts";
import { scaleSpringLag } from "./camera_lag.ts";

/** Seconds over which the look-ahead offset settles (diorama.md: smoothed over 0.4 s). */
const LOOK_AHEAD_SECONDS = 0.4;
/** Slower than this (m/s), the followed point counts as standing still. */
const LOOK_AHEAD_MIN_SPEED = 0.5;

/** The three-quarter rig and its follow state. */
export class ThreeQuarterRig implements CameraRigBehaviour {
  readonly #springs = createSprings();
  readonly #goal: Vec3 = vec3.create();
  readonly #focus: Vec3 = vec3.create();
  readonly #lookAhead: Vec3 = vec3.create();
  readonly #previousGoal: Vec3 = vec3.create();
  readonly #aim: Vec3 = vec3.create();
  /** The style's follow spring with the accessibility lag scale applied (M18 §13.1). */
  readonly #follow = { stiffness: 0, damping: 0, mass: 1 };
  readonly #saved = {
    springs: createSprings(),
    focus: vec3.create(),
    lookAhead: vec3.create(),
    previousGoal: vec3.create(),
  };

  update(frame: Readonly<RigFrame>, out: RigPose): void {
    const cameraStyle = frame.cameraStyle;
    const camera = frame.camera?.camera;
    const yawDeg = cameraStyle.yawDeg + (camera?.yawDeg ?? 0);
    vec3.copy(this.#goal, frame.followed);
    this.#goal.y += cameraStyle.targetHeight;

    if (frame.snap) this.#snap(this.#goal);
    else if (frame.dt > 0) this.#advance(frame, yawDeg, frame.dt);

    this.#aim.x = this.#springs[0].value;
    this.#aim.y = this.#springs[1].value;
    this.#aim.z = this.#springs[2].value;
    const pitchDeg = limitPitch(cameraStyle.pitchDeg + (camera?.pitchDeg ?? 0));
    const distance = frame.groupDistance > 0
      ? frame.groupDistance
      : cameraStyle.distance * (camera?.zoom ?? 1);
    followPose(out, this.#aim, yawDeg, pitchDeg, distance);
    out.fovDeg = cameraStyle.fovDeg;
    out.near = cameraStyle.near;
    out.far = cameraStyle.far;
    out.rollDeg = cameraStyle.rollDeg;
    out.yawDeg = yawDeg;
    out.pitchDeg = pitchDeg;
    out.distance = distance;
  }

  save(): void {
    copySprings(this.#saved.springs, this.#springs);
    vec3.copy(this.#saved.focus, this.#focus);
    vec3.copy(this.#saved.lookAhead, this.#lookAhead);
    vec3.copy(this.#saved.previousGoal, this.#previousGoal);
  }

  restore(): void {
    copySprings(this.#springs, this.#saved.springs);
    vec3.copy(this.#focus, this.#saved.focus);
    vec3.copy(this.#lookAhead, this.#saved.lookAhead);
    vec3.copy(this.#previousGoal, this.#saved.previousGoal);
  }

  #snap(goal: Readonly<Vec3>): void {
    vec3.copy(this.#focus, goal);
    vec3.copy(this.#previousGoal, goal);
    vec3.set(this.#lookAhead, 0, 0, 0);
    this.#springs[0].value = goal.x;
    this.#springs[1].value = goal.y;
    this.#springs[2].value = goal.z;
    for (const spring of this.#springs) spring.velocity = 0;
  }

  #advance(frame: Readonly<RigFrame>, yawDeg: number, dt: number): void {
    const cameraStyle = frame.cameraStyle;
    const goal = this.#goal;
    const yaw = degToRad(yawDeg);
    // Camera-relative ground axes (core yaw convention: at yaw 0 the camera looks toward -Z).
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    const backX = Math.sin(yaw);
    const backZ = Math.cos(yaw);

    // Dead zone: move the focus only as far as needed to keep the followed point inside it.
    const dx = goal.x - this.#focus.x;
    const dz = goal.z - this.#focus.z;
    const alongRight = dx * rightX + dz * rightZ;
    const alongBack = dx * backX + dz * backZ;
    const pushRight = excess(alongRight, cameraStyle.deadZone.width / 2);
    const pushBack = excess(alongBack, cameraStyle.deadZone.depth / 2);
    this.#focus.x += rightX * pushRight + backX * pushBack;
    this.#focus.z += rightZ * pushRight + backZ * pushBack;
    this.#focus.y = goal.y;

    // Look-ahead: lead the view in the horizontal move direction, smoothed over 0.4 s.
    const velocityX = (goal.x - this.#previousGoal.x) / dt;
    const velocityZ = (goal.z - this.#previousGoal.z) / dt;
    vec3.copy(this.#previousGoal, goal);
    const speed = Math.hypot(velocityX, velocityZ);
    const lead = speed > LOOK_AHEAD_MIN_SPEED ? cameraStyle.lookAhead / speed : 0;
    const lambda = 3 / LOOK_AHEAD_SECONDS; // ~95 % settled after 0.4 s
    this.#lookAhead.x = damp(this.#lookAhead.x, velocityX * lead, lambda, dt);
    this.#lookAhead.z = damp(this.#lookAhead.z, velocityZ * lead, lambda, dt);

    // Spring toward focus + look-ahead, in sub-steps small enough to stay stable.
    const follow = scaleSpringLag(this.#follow, cameraStyle.follow, frame);
    const steps = Math.max(1, Math.ceil(dt / MAX_SPRING_STEP));
    const step = dt / steps;
    for (let index = 0; index < steps; index++) {
      springStep(this.#springs[0], this.#focus.x + this.#lookAhead.x, follow, step);
      springStep(this.#springs[1], this.#focus.y, follow, step);
      springStep(this.#springs[2], this.#focus.z + this.#lookAhead.z, follow, step);
    }
  }
}

/** How far `value` lies outside [-half, half] (signed; 0 inside). */
function excess(value: number, half: number): number {
  if (value > half) return value - half;
  if (value < -half) return value + half;
  return 0;
}
