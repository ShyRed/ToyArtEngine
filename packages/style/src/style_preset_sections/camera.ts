/**
 * Camera section of a Style Preset (M01 contract §4, M03 §3.1).
 *
 * @module
 */

import type { SpringParams } from "@toyart/core";

/** M01 refinement of CameraStyle plus the M03 side-scroller numbers and shake scale. */
export interface CameraStyle {
  /** Discrete and never blended (M03 §4.1): only `set` changes it. */
  projection: "perspective" | "nearOrtho";
  pitchDeg: number;
  yawDeg: number;
  /** 0 except during transformation events. */
  rollDeg: number;
  fovDeg: number;
  distance: number;
  lookAhead: number;
  follow: SpringParams;
  /** Added in M01. Diorama: 1 / 120. */
  near: number;
  far: number;
  /** Added in M01: ground-plane dead zone around the target, meters. Diorama: { width: 1.0, depth: 0.6 }. */
  deadZone: { width: number; depth: number };
  /** Added in M01: aim point height above the target's position. Diorama: 0.5. */
  targetHeight: number;
  /** Multiplies screen shake and roll on top of renderer.shakeScale; "reduceMotion" sets 0. */
  shakeScale: number;
  /**
   * The side-scroller rig's numbers, moved from CAMERA_RIG_DEFAULTS.sideScroller (M02 §18). The
   * three-quarter fields above are read only by the threeQuarter rig, these only by the sideScroller
   * rig. Both shipped presets carry identical values in both places (§3.4, §3.5).
   */
  sideScroller: SideScrollerCameraStyle;
}

/** Same keys and units as M02's CAMERA_RIG_DEFAULTS.sideScroller (§11.3 says how the rig reads them). */
export interface SideScrollerCameraStyle {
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
  follow: SpringParams;
}
