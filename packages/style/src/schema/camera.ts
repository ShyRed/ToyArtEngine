/**
 * Schema of the `camera` section (STY-01, M01 refinements; M03 adds `shakeScale` and
 * `sideScroller`).
 *
 * @module
 */

import { field, type Fields } from "@toyart/core";
import { ratio, seconds, spring } from "./field_helpers.ts";

/** A length in meters, 0..max. */
function meters(doc: string, max: number) {
  return field.number({ min: 0, max, unit: "m", doc });
}

/** Fields of SideScrollerCameraStyle (the M02 CAMERA_RIG_DEFAULTS.sideScroller keys). */
export const sideScrollerCameraFields = {
  fovDeg: field.number({ default: 20, min: 1, max: 120, unit: "deg", doc: "Vertical FOV." }),
  distance: field.number({ default: 30, min: 0.1, max: 1_000, unit: "m", doc: "Distance." }),
  pitchDeg: field.number({ min: -90, max: 90, unit: "deg", doc: "Pitch down from the horizon." }),
  near: field.number({ default: 1, min: 0.001, max: 1_000, unit: "m", doc: "Near plane." }),
  far: field.number({ default: 400, min: 0.01, max: 100_000, unit: "m", doc: "Far plane." }),
  verticalOffset: field.number({ min: -20, max: 20, unit: "m", doc: "Aim height offset." }),
  deadZoneHalfWidth: meters("Horizontal dead zone half width.", 20),
  lookAhead: meters("Look-ahead in the facing direction.", 20),
  lookAheadBlendSeconds: seconds("Look-ahead blend time."),
  lookAheadReverseDelaySeconds: seconds("Delay before the look-ahead reverses."),
  groundFollowRate: field.number({ min: 0, max: 100, unit: "1/s", doc: "Ground follow rate." }),
  airWindowHeight: meters("Air window height above the ground line.", 50),
  airWindowBelow: meters("Air window below the ground line.", 50),
  fallLookDownAfterSeconds: seconds("Falling time before looking down."),
  fallLookDown: meters("Look-down offset while falling.", 50),
  fallLookDownSeconds: seconds("Look-down blend time."),
  boundsSoftStopSeconds: seconds("Soft stop time at the camera bounds."),
  follow: spring("Follow spring."),
} satisfies Fields;

/** Fields of CameraStyle. */
export const cameraFields = {
  projection: field.enum(["perspective", "nearOrtho"], {
    doc: "Projection (discrete; never blended, only style.set changes it).",
  }),
  pitchDeg: field.number({ min: 0, max: 90, unit: "deg", doc: "Pitch down from the horizon." }),
  yawDeg: field.number({ min: -360, max: 360, unit: "deg", doc: "Yaw around +Y." }),
  rollDeg: field.number({ min: -180, max: 180, unit: "deg", doc: "Roll (0 except events)." }),
  fovDeg: field.number({ default: 22, min: 1, max: 120, unit: "deg", doc: "Vertical FOV." }),
  distance: field.number({
    default: 28,
    min: 0.1,
    max: 1_000,
    unit: "m",
    doc: "Distance to the target along the view direction.",
  }),
  lookAhead: field.number({ min: 0, max: 20, unit: "m", doc: "Look-ahead in move direction." }),
  follow: spring("Follow spring."),
  near: field.number({
    default: 1,
    min: 0.001,
    max: 1_000,
    unit: "m",
    doc: "Near plane; less than far.",
  }),
  far: field.number({ default: 120, min: 0.01, max: 100_000, unit: "m", doc: "Far plane." }),
  deadZone: field.object({
    width: field.number({ min: 0, max: 20, unit: "m", doc: "Dead zone width (X)." }),
    depth: field.number({ min: 0, max: 20, unit: "m", doc: "Dead zone depth (Z)." }),
  }, { doc: "Ground-plane dead zone around the target." }),
  targetHeight: field.number({
    min: -10,
    max: 10,
    unit: "m",
    doc: "Aim point height above the target's position.",
  }),
  shakeScale: ratio("Multiplies screen shake and roll; reduceMotion sets 0.", 2),
  sideScroller: field.object(sideScrollerCameraFields, {
    doc: "The side-scroller rig's numbers (read only by the sideScroller rig).",
  }),
} satisfies Fields;
