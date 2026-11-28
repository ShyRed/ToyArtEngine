/**
 * Effective follow/orbit/free settings of one camera (REN-03; M02 contract §8.2): `rigSettings`
 * when present and valid, else the rig defaults.
 *
 * @module
 */

import type { ComponentData } from "@toyart/core";
import type { Camera } from "../components.ts";
import { CAMERA_RIG_DEFAULTS, type CameraRigName } from "./rig_defaults.ts";

/** Effective follow/orbit/free settings of one camera. */
export interface FollowSettings {
  distance: number;
  minPitchDeg: number;
  maxPitchDeg: number;
  stiffness: number;
  damping: number;
}

/**
 * camera.rigSettings when present and valid, else CAMERA_RIG_DEFAULTS.follow (free: its own pitch
 * limits); an inverted pitch range falls back to the defaults' range. Writes `out`, allocation-free.
 * Used by the rigs and by engine.cameraControl (pitch clamp), so both clamp identically.
 *
 * The threeQuarter and sideScroller rigs do not read these settings; for them the result is the
 * follow defaults (or `rigSettings`), like for `follow`.
 */
export function resolveFollowSettings(
  out: FollowSettings,
  camera: Readonly<ComponentData<typeof Camera>>,
  rig: CameraRigName,
): FollowSettings {
  const follow = CAMERA_RIG_DEFAULTS.follow;
  const pitchDefaults = rig === "free" ? CAMERA_RIG_DEFAULTS.free : follow;
  const settings = camera.rigSettings;
  if (settings === undefined) {
    out.distance = follow.distance;
    out.stiffness = follow.follow.stiffness;
    out.damping = follow.follow.damping;
    out.minPitchDeg = pitchDefaults.minPitchDeg;
    out.maxPitchDeg = pitchDefaults.maxPitchDeg;
    return out;
  }
  out.distance = settings.distance;
  out.stiffness = settings.stiffness;
  out.damping = settings.damping;
  if (settings.minPitchDeg <= settings.maxPitchDeg) {
    out.minPitchDeg = settings.minPitchDeg;
    out.maxPitchDeg = settings.maxPitchDeg;
  } else {
    // Inverted range: render logs TAE2007 and the defaults' range applies.
    out.minPitchDeg = pitchDefaults.minPitchDeg;
    out.maxPitchDeg = pitchDefaults.maxPitchDeg;
  }
  return out;
}
