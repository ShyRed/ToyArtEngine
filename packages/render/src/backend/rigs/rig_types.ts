/**
 * What the camera dispatcher (`../camera_rig.ts`) hands every Camera Rig and what a rig gives back.
 *
 * A rig owns only derived render state (springs, framing, avoidance distance). It reads the used
 * camera's Component data and writes nothing back (invariant P9; review rule for this folder).
 *
 * @module
 */

import type { EntityId, EntityWith, Vec3 } from "@toyart/core";
import type { CameraStyleValues } from "../../camera/camera_params.ts";
import type { CameraPhysics } from "../../render_plugin.ts";

/** One rig run: refilled by the dispatcher every Frame (never allocated per Frame). */
export interface RigFrame {
  /** The used camera; undefined renders the default pose (three-quarter rig aimed at the origin). */
  camera: EntityWith<"camera"> | undefined;
  /** The followed point (interpolated when drawn), before any target height. */
  readonly followed: Vec3;
  /** The followed Entity when `camera.follow` is alive, else null (avoidance ignore, ground reads). */
  followedId: EntityId | null;
  /** The camera Entity's own position (its transform, else the origin); the free rig sits there. */
  readonly own: Vec3;
  /** This Frame's camera numbers from the interpolated Style Vector (M03 §11.2). */
  cameraStyle: Readonly<CameraStyleValues>;
  /** Clamped Frame delta in seconds (the real delta, or time.delta during step()). */
  dt: number;
  /** True on the Frame the rig takes over a camera, and for deterministic captures: no spring, no smoothing. */
  snap: boolean;
  /** Width / height of the view. */
  aspect: number;
  /** Physics reads for avoidance and ground framing; undefined when render is used alone. */
  physics: CameraPhysics | undefined;
  /** The camera's bounds when present and valid (TAE2007 otherwise), else undefined. */
  bounds: { readonly min: Readonly<Vec3>; readonly max: Readonly<Vec3> } | undefined;
  /**
   * The Group Camera's smoothed distance (m) replacing the rig's distance × zoom, or 0 when no
   * Group Camera applies (M20 §8.4; `group_follow.ts` writes it, threeQuarter and sideScroller read it).
   */
  groupDistance: number;
  /**
   * Since M18 (§13.1): `renderer.accessibility.cameraLagScale`, clamped to 0.25..1 (absent: 1).
   * Follow springs respond `lagScale` times as slowly (`camera_lag.ts`).
   */
  lagScale?: number;
}

/** A rig's result for one Frame (reused; the rig overwrites every field). */
export interface RigPose {
  /** Camera position (float64 World Position). */
  readonly position: Vec3;
  /** Look-at point (float64 World Position); also the aim point the lights follow. */
  readonly target: Vec3;
  fovDeg: number;
  near: number;
  far: number;
  rollDeg: number;
  /** World yaw (deg) the camera looks along (key light, shake axes). */
  yawDeg: number;
  /** Pitch (deg) of the view below the horizon. */
  pitchDeg: number;
  /** Distance from the camera to the look-at point (m). */
  distance: number;
}

/** A Camera Rig: computes the pose of the used camera from its data and the followed point. */
export interface CameraRigBehaviour {
  update(frame: Readonly<RigFrame>, out: RigPose): void;
  /** Keeps a copy of the rig's state (springs, framing), for a deterministic capture (§11.6). */
  save(): void;
  /** Restores the copy {@link save} kept, so the next regular Frame is undisturbed. */
  restore(): void;
}

/** A spring axis (core `springStep` state). */
export interface SpringAxis {
  value: number;
  velocity: number;
}

/** Copies spring axes `from` → `to` (same length). */
export function copySprings(to: readonly SpringAxis[], from: readonly SpringAxis[]): void {
  for (let index = 0; index < to.length; index++) {
    to[index].value = from[index].value;
    to[index].velocity = from[index].velocity;
  }
}

/** Three fresh spring axes (setup only). */
export function createSprings(): [SpringAxis, SpringAxis, SpringAxis] {
  return [{ value: 0, velocity: 0 }, { value: 0, velocity: 0 }, { value: 0, velocity: 0 }];
}

/** A pose with fresh vectors (setup only). */
export function createRigPose(): RigPose {
  return {
    position: { x: 0, y: 0, z: 0 },
    target: { x: 0, y: 0, z: 0 },
    fovDeg: 50,
    near: 0.1,
    far: 400,
    rollDeg: 0,
    yawDeg: 0,
    pitchDeg: 0,
    distance: 0,
  };
}

/** Copies every field of `from` into `out`. */
export function copyRigPose(out: RigPose, from: Readonly<RigPose>): void {
  out.position.x = from.position.x;
  out.position.y = from.position.y;
  out.position.z = from.position.z;
  out.target.x = from.target.x;
  out.target.y = from.target.y;
  out.target.z = from.target.z;
  out.fovDeg = from.fovDeg;
  out.near = from.near;
  out.far = from.far;
  out.rollDeg = from.rollDeg;
  out.yawDeg = from.yawDeg;
  out.pitchDeg = from.pitchDeg;
  out.distance = from.distance;
}

/** Largest spring sub-step, for stability at low frame rates. */
export const MAX_SPRING_STEP = 1 / 120;

/** Pitch limits every rig respects, so the view never flips over the pole. */
export const PITCH_LIMIT_DEG = 89;

/** `pitch` limited to ±89°. */
export function limitPitch(pitch: number): number {
  return pitch > PITCH_LIMIT_DEG
    ? PITCH_LIMIT_DEG
    : pitch < -PITCH_LIMIT_DEG
    ? -PITCH_LIMIT_DEG
    : pitch;
}
