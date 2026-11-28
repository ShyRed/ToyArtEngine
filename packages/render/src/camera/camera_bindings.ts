/**
 * STYLE_BINDINGS part (M03 contract §6.6): camera.* channels (stream C), bound by the camera rigs.
 * Stream 0 fixed the channel list; the owning stream edits only this part.
 *
 * @module
 */

import type { StyleBinding } from "../materials/style_binding_type.ts";

/** The channels of this part and what each drives. */
export const CAMERA_BINDINGS: readonly StyleBinding[] = [
  { channel: "camera.pitchDeg", target: "camera:threeQuarter.pitchDeg" },
  { channel: "camera.yawDeg", target: "camera:threeQuarter.yawDeg" },
  { channel: "camera.rollDeg", target: "camera:threeQuarter.rollDeg" },
  { channel: "camera.fovDeg", target: "camera:threeQuarter.fovDeg" },
  { channel: "camera.distance", target: "camera:threeQuarter.distance" },
  { channel: "camera.lookAhead", target: "camera:threeQuarter.lookAhead" },
  { channel: "camera.follow.stiffness", target: "camera:threeQuarter.follow.stiffness" },
  { channel: "camera.follow.damping", target: "camera:threeQuarter.follow.damping" },
  { channel: "camera.follow.mass", target: "camera:threeQuarter.follow.mass" },
  { channel: "camera.near", target: "camera:threeQuarter.near" },
  { channel: "camera.far", target: "camera:threeQuarter.far" },
  { channel: "camera.deadZone.width", target: "camera:threeQuarter.deadZone.width" },
  { channel: "camera.deadZone.depth", target: "camera:threeQuarter.deadZone.depth" },
  { channel: "camera.targetHeight", target: "camera:threeQuarter.targetHeight" },
  { channel: "camera.shakeScale", target: "camera:threeQuarter.shakeScale" },
  { channel: "camera.sideScroller.fovDeg", target: "camera:sideScroller.fovDeg" },
  { channel: "camera.sideScroller.distance", target: "camera:sideScroller.distance" },
  { channel: "camera.sideScroller.pitchDeg", target: "camera:sideScroller.pitchDeg" },
  { channel: "camera.sideScroller.near", target: "camera:sideScroller.near" },
  { channel: "camera.sideScroller.far", target: "camera:sideScroller.far" },
  { channel: "camera.sideScroller.verticalOffset", target: "camera:sideScroller.verticalOffset" },
  {
    channel: "camera.sideScroller.deadZoneHalfWidth",
    target: "camera:sideScroller.deadZoneHalfWidth",
  },
  { channel: "camera.sideScroller.lookAhead", target: "camera:sideScroller.lookAhead" },
  {
    channel: "camera.sideScroller.lookAheadBlendSeconds",
    target: "camera:sideScroller.lookAheadBlendSeconds",
  },
  {
    channel: "camera.sideScroller.lookAheadReverseDelaySeconds",
    target: "camera:sideScroller.lookAheadReverseDelaySeconds",
  },
  {
    channel: "camera.sideScroller.groundFollowRate",
    target: "camera:sideScroller.groundFollowRate",
  },
  { channel: "camera.sideScroller.airWindowHeight", target: "camera:sideScroller.airWindowHeight" },
  { channel: "camera.sideScroller.airWindowBelow", target: "camera:sideScroller.airWindowBelow" },
  {
    channel: "camera.sideScroller.fallLookDownAfterSeconds",
    target: "camera:sideScroller.fallLookDownAfterSeconds",
  },
  { channel: "camera.sideScroller.fallLookDown", target: "camera:sideScroller.fallLookDown" },
  {
    channel: "camera.sideScroller.fallLookDownSeconds",
    target: "camera:sideScroller.fallLookDownSeconds",
  },
  {
    channel: "camera.sideScroller.boundsSoftStopSeconds",
    target: "camera:sideScroller.boundsSoftStopSeconds",
  },
  {
    channel: "camera.sideScroller.follow.stiffness",
    target: "camera:sideScroller.follow.stiffness",
  },
  { channel: "camera.sideScroller.follow.damping", target: "camera:sideScroller.follow.damping" },
  { channel: "camera.sideScroller.follow.mass", target: "camera:sideScroller.follow.mass" },
];
