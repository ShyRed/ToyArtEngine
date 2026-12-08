/**
 * Follow and orbit Camera Rigs (REN-03; M02 contract §8.3), sharing one geometry.
 *
 * With `s = resolveFollowSettings(camera, rig)`: aim = followed point + 0.5 m; yaw =
 * `camera.yawDeg`; pitch = 20° + `camera.pitchDeg`, clamped to [`s.minPitchDeg`, `s.maxPitchDeg`];
 * distance = `s.distance × zoom`. `follow` springs the aim (`s.stiffness`, `s.damping`, mass 1);
 * `orbit` uses the aim directly. With `camera.collision` and a `CameraPhysics` seam, a sphere of
 * 0.2 m is cast from the aim toward the camera every Frame and `avoidCollision` pulls the camera in
 * at once and lets it recover at 4 m/s (never closer than 0.6 m).
 *
 * @module
 */

import { clamp, springStep, type Vec3, vec3 } from "@toyart/core";
import { avoidCollision, followPose } from "../../camera/follow_pose.ts";
import { CAMERA_RIG_DEFAULTS } from "../../camera/rig_defaults.ts";
import { type FollowSettings, resolveFollowSettings } from "../../camera/rig_settings.ts";
import {
  type CameraRigBehaviour,
  copySprings,
  createSprings,
  MAX_SPRING_STEP,
  type RigFrame,
  type RigPose,
} from "./rig_types.ts";
import { scaleSpringLag } from "./camera_lag.ts";

const DEFAULTS = CAMERA_RIG_DEFAULTS.follow;

/** The follow rig (`spring: true`) or the orbit rig (`spring: false`). */
export class FollowRig implements CameraRigBehaviour {
  readonly #spring: boolean;
  readonly #settings: FollowSettings = {
    distance: DEFAULTS.distance,
    minPitchDeg: DEFAULTS.minPitchDeg,
    maxPitchDeg: DEFAULTS.maxPitchDeg,
    stiffness: DEFAULTS.follow.stiffness,
    damping: DEFAULTS.follow.damping,
  };
  readonly #springParams = { stiffness: 0, damping: 0, mass: 1 };
  readonly #springs = createSprings();
  readonly #savedSprings = createSprings();
  #savedDistance = 0;
  readonly #goal: Vec3 = vec3.create();
  readonly #aim: Vec3 = vec3.create();
  readonly #direction: Vec3 = vec3.create();
  readonly #probe = { position: vec3.create(), target: vec3.create() };
  /** The avoidance distance currently used (m). */
  #distance = 0;

  constructor(spring: boolean) {
    this.#spring = spring;
  }

  update(frame: Readonly<RigFrame>, out: RigPose): void {
    const camera = frame.camera?.camera;
    const settings = this.#settings;
    if (camera !== undefined) {
      resolveFollowSettings(settings, camera, this.#spring ? "follow" : "orbit");
    }
    vec3.copy(this.#goal, frame.followed);
    this.#goal.y += DEFAULTS.targetHeight;

    if (frame.snap || !this.#spring) {
      this.#snapAim(this.#goal);
    } else if (frame.dt > 0) {
      this.#advanceAim(frame);
    }
    this.#aim.x = this.#springs[0].value;
    this.#aim.y = this.#springs[1].value;
    this.#aim.z = this.#springs[2].value;

    const yawDeg = camera?.yawDeg ?? 0;
    const pitchDeg = clamp(
      DEFAULTS.pitchDeg + (camera?.pitchDeg ?? 0),
      settings.minPitchDeg,
      settings.maxPitchDeg,
    );
    const desired = settings.distance * (camera?.zoom ?? 1);
    const distance = this.#avoid(frame, yawDeg, pitchDeg, desired);

    followPose(out, this.#aim, yawDeg, pitchDeg, distance);
    out.fovDeg = DEFAULTS.fovDeg;
    out.near = DEFAULTS.near;
    out.far = DEFAULTS.far;
    out.rollDeg = 0;
    out.yawDeg = yawDeg;
    out.pitchDeg = pitchDeg;
    out.distance = distance;
  }

  save(): void {
    copySprings(this.#savedSprings, this.#springs);
    this.#savedDistance = this.#distance;
  }

  restore(): void {
    copySprings(this.#springs, this.#savedSprings);
    this.#distance = this.#savedDistance;
  }

  /** The distance after camera avoidance (the desired distance without collision or physics). */
  #avoid(frame: Readonly<RigFrame>, yawDeg: number, pitchDeg: number, desired: number): number {
    const physics = frame.physics;
    if (physics === undefined || frame.camera?.camera.collision !== true) {
      this.#distance = desired;
      return desired;
    }
    // Unit direction from the aim toward the camera: the pose at distance 1.
    followPose(this.#probe, this.#aim, yawDeg, pitchDeg, 1);
    vec3.sub(this.#direction, this.#probe.position, this.#aim);
    const hit = physics.castSphere(
      this.#aim,
      this.#direction,
      desired,
      DEFAULTS.collisionRadius,
      frame.followedId,
    );
    // A snap starts from "no current distance", so avoidance applies at once.
    this.#distance = avoidCollision(
      frame.snap ? 0 : this.#distance,
      desired,
      hit,
      frame.dt,
      DEFAULTS,
    );
    return this.#distance;
  }

  #snapAim(goal: Readonly<Vec3>): void {
    this.#springs[0].value = goal.x;
    this.#springs[1].value = goal.y;
    this.#springs[2].value = goal.z;
    for (const spring of this.#springs) spring.velocity = 0;
  }

  #advanceAim(frame: Readonly<RigFrame>): void {
    const dt = frame.dt;
    const params = this.#springParams;
    params.stiffness = this.#settings.stiffness;
    params.damping = this.#settings.damping;
    params.mass = 1;
    scaleSpringLag(params, params, frame); // M18 §13.1: the accessibility lag scale
    const steps = Math.max(1, Math.ceil(dt / MAX_SPRING_STEP));
    const step = dt / steps;
    for (let index = 0; index < steps; index++) {
      springStep(this.#springs[0], this.#goal.x, params, step);
      springStep(this.#springs[1], this.#goal.y, params, step);
      springStep(this.#springs[2], this.#goal.z, params, step);
    }
  }
}
