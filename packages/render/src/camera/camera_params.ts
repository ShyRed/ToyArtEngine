/**
 * Camera numbers from the Style Vector (M03 contract §11.2, §11.3): the three-quarter rig reads
 * `camera.*` and the side-scroller rig `camera.sideScroller.*`, both interpolated per Frame through
 * the render scratch vector, so a style transition moves the camera smoothly and never re-reads
 * `style.preset`. Pure and allocation-free per call.
 *
 * @module
 */

import { styleChannel } from "@toyart/style";
import { CAMERA_RIG_DEFAULTS } from "./rig_defaults.ts";

/** A spring's numbers (core `springStep` parameters). */
export interface CameraSpring {
  stiffness: number;
  damping: number;
  mass: number;
}

/** The side-scroller rig's numbers (`camera.sideScroller`). */
export interface SideScrollerCameraValues {
  fovDeg: number;
  distance: number;
  pitchDeg: number;
  near: number;
  far: number;
  verticalOffset: number;
  deadZoneHalfWidth: number;
  lookAhead: number;
  lookAheadBlendSeconds: number;
  lookAheadReverseDelaySeconds: number;
  groundFollowRate: number;
  airWindowHeight: number;
  airWindowBelow: number;
  fallLookDownAfterSeconds: number;
  fallLookDown: number;
  fallLookDownSeconds: number;
  boundsSoftStopSeconds: number;
  readonly follow: CameraSpring;
}

/** Every camera number the rigs read (the `camera` style section's numeric channels). */
export interface CameraStyleValues {
  pitchDeg: number;
  yawDeg: number;
  rollDeg: number;
  fovDeg: number;
  distance: number;
  lookAhead: number;
  readonly follow: CameraSpring;
  near: number;
  far: number;
  readonly deadZone: { width: number; depth: number };
  targetHeight: number;
  shakeScale: number;
  readonly sideScroller: SideScrollerCameraValues;
}

const SIDE_KEYS = [
  "fovDeg",
  "distance",
  "pitchDeg",
  "near",
  "far",
  "verticalOffset",
  "deadZoneHalfWidth",
  "lookAhead",
  "lookAheadBlendSeconds",
  "lookAheadReverseDelaySeconds",
  "groundFollowRate",
  "airWindowHeight",
  "airWindowBelow",
  "fallLookDownAfterSeconds",
  "fallLookDown",
  "fallLookDownSeconds",
  "boundsSoftStopSeconds",
] as const;

const TOP_KEYS = [
  "pitchDeg",
  "yawDeg",
  "rollDeg",
  "fovDeg",
  "distance",
  "lookAhead",
  "near",
  "far",
  "targetHeight",
  "shakeScale",
] as const;

const SPRING_KEYS = ["stiffness", "damping", "mass"] as const;

/** Channel offsets, looked up once. */
const OFFSETS = {
  top: TOP_KEYS.map((key) => styleChannel(`camera.${key}`)),
  follow: SPRING_KEYS.map((key) => styleChannel(`camera.follow.${key}`)),
  deadZoneWidth: styleChannel("camera.deadZone.width"),
  deadZoneDepth: styleChannel("camera.deadZone.depth"),
  side: SIDE_KEYS.map((key) => styleChannel(`camera.sideScroller.${key}`)),
  sideFollow: SPRING_KEYS.map((key) => styleChannel(`camera.sideScroller.follow.${key}`)),
};

/** Fresh values: the shipped presets' camera numbers (setup only). */
export function createCameraStyleValues(): CameraStyleValues {
  const side = CAMERA_RIG_DEFAULTS.sideScroller;
  return {
    pitchDeg: 52,
    yawDeg: 0,
    rollDeg: 0,
    fovDeg: 22,
    distance: 28,
    lookAhead: 1.2,
    follow: { stiffness: 120, damping: 20, mass: 1 },
    near: 1,
    far: 120,
    deadZone: { width: 1, depth: 0.6 },
    targetHeight: 0.5,
    shakeScale: 1,
    sideScroller: { ...side, follow: { ...side.follow } },
  };
}

/** Fills `out` from a Style Vector (the Frame's interpolated one, or a Tick's). Allocation-free. */
export function cameraStyleFromVector(
  vector: Readonly<Float64Array>,
  out: CameraStyleValues,
): CameraStyleValues {
  for (let index = 0; index < TOP_KEYS.length; index++) {
    out[TOP_KEYS[index]] = vector[OFFSETS.top[index]];
  }
  for (let index = 0; index < SPRING_KEYS.length; index++) {
    out.follow[SPRING_KEYS[index]] = vector[OFFSETS.follow[index]];
    out.sideScroller.follow[SPRING_KEYS[index]] = vector[OFFSETS.sideFollow[index]];
  }
  out.deadZone.width = vector[OFFSETS.deadZoneWidth];
  out.deadZone.depth = vector[OFFSETS.deadZoneDepth];
  for (let index = 0; index < SIDE_KEYS.length; index++) {
    out.sideScroller[SIDE_KEYS[index]] = vector[OFFSETS.side[index]];
  }
  return out;
}
