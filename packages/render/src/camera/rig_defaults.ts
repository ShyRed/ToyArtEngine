/**
 * Camera Rig defaults (REN-03, REN-05; M02 contract §8.2): pure data.
 *
 * `sideScroller` follows the Storybook camera numbers (docs/art-style); `follow`, `orbit` and
 * `free` are chosen for a 1 m toy character in a park (6 m behind at 20° keeps it at about 1/8 of
 * the screen height with a 50° lens). The follow/orbit/free distance, pitch limits and spring are
 * per-camera overridable through `camera.rigSettings`; every other number is a constant in M02.
 *
 * @module
 */

/** A resolved Camera Rig (`camera.rig` without `auto`). */
export type CameraRigName = "threeQuarter" | "sideScroller" | "follow" | "orbit" | "free";

/** The follow/orbit numbers shared by both rigs. */
const FOLLOW_NUMBERS = {
  fovDeg: 50,
  distance: 6,
  pitchDeg: 20,
  minPitchDeg: -20,
  maxPitchDeg: 60,
  targetHeight: 0.5,
  near: 0.1,
  far: 400,
  collisionRadius: 0.2,
  collisionMargin: 0.05,
  minDistance: 0.6,
  collisionRecoverSpeed: 4,
} as const;

/** Defaults of every Camera Rig. */
export const CAMERA_RIG_DEFAULTS: {
  /** Reads style.camera (M01 behaviour, unchanged). */
  readonly threeQuarter: { readonly source: "style.camera" };
  readonly sideScroller: {
    readonly fovDeg: 20;
    readonly distance: 30;
    readonly pitchDeg: 4;
    readonly near: 1;
    readonly far: 400;
    readonly verticalOffset: 1.5;
    readonly deadZoneHalfWidth: 0.75;
    readonly lookAhead: 2.5;
    readonly lookAheadBlendSeconds: 0.6;
    readonly lookAheadReverseDelaySeconds: 0.25;
    readonly groundFollowRate: 3;
    readonly airWindowHeight: 2.5;
    readonly airWindowBelow: 1;
    readonly fallLookDownAfterSeconds: 1;
    readonly fallLookDown: 2;
    readonly fallLookDownSeconds: 0.4;
    readonly boundsSoftStopSeconds: 0.5;
    readonly follow: { readonly stiffness: 120; readonly damping: 20; readonly mass: 1 };
  };
  readonly follow: typeof FOLLOW_NUMBERS & {
    readonly follow: { readonly stiffness: 120; readonly damping: 20; readonly mass: 1 };
  };
  /** Same keys and values as follow, with follow: null (no spring). */
  readonly orbit: typeof FOLLOW_NUMBERS & { readonly follow: null };
  readonly free: {
    readonly fovDeg: 60;
    readonly near: 0.1;
    readonly far: 400;
    readonly minPitchDeg: -89;
    readonly maxPitchDeg: 89;
    readonly moveSpeed: 8;
  };
} = Object.freeze({
  threeQuarter: Object.freeze({ source: "style.camera" } as const),
  sideScroller: Object.freeze(
    {
      fovDeg: 20,
      distance: 30,
      pitchDeg: 4,
      near: 1,
      far: 400,
      verticalOffset: 1.5,
      deadZoneHalfWidth: 0.75,
      lookAhead: 2.5,
      lookAheadBlendSeconds: 0.6,
      lookAheadReverseDelaySeconds: 0.25,
      groundFollowRate: 3,
      airWindowHeight: 2.5,
      airWindowBelow: 1,
      fallLookDownAfterSeconds: 1,
      fallLookDown: 2,
      fallLookDownSeconds: 0.4,
      boundsSoftStopSeconds: 0.5,
      follow: Object.freeze({ stiffness: 120, damping: 20, mass: 1 } as const),
    } as const,
  ),
  follow: Object.freeze(
    {
      ...FOLLOW_NUMBERS,
      follow: Object.freeze({ stiffness: 120, damping: 20, mass: 1 } as const),
    } as const,
  ),
  orbit: Object.freeze({ ...FOLLOW_NUMBERS, follow: null } as const),
  free: Object.freeze(
    {
      fovDeg: 60,
      near: 0.1,
      far: 400,
      minPitchDeg: -89,
      maxPitchDeg: 89,
      moveSpeed: 8,
    } as const,
  ),
});
