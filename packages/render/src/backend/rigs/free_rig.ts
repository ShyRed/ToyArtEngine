/**
 * Free Camera Rig (REN-03; M02 contract §8.3): the camera sits at its own `transform` and looks
 * along `yawDeg` / `pitchDeg` (pitch clamped to the effective limits, default ±89°). Engine's
 * `engine.cameraControl` flies the transform with `move`; this rig only reads it.
 *
 * @module
 */

import { clamp, degToRad } from "@toyart/core";
import { CAMERA_RIG_DEFAULTS } from "../../camera/rig_defaults.ts";
import { type FollowSettings, resolveFollowSettings } from "../../camera/rig_settings.ts";
import type { CameraRigBehaviour, RigFrame, RigPose } from "./rig_types.ts";

const DEFAULTS = CAMERA_RIG_DEFAULTS.free;
/** How far ahead of the camera the look-at point (and the lights' aim) lies (m). */
const LOOK_DISTANCE = 10;

/** The free rig (stateless: no spring, no smoothing). */
export class FreeRig implements CameraRigBehaviour {
  readonly #settings: FollowSettings = {
    distance: CAMERA_RIG_DEFAULTS.follow.distance,
    minPitchDeg: DEFAULTS.minPitchDeg,
    maxPitchDeg: DEFAULTS.maxPitchDeg,
    stiffness: 0,
    damping: 0,
  };

  /** Stateless: nothing to keep. */
  save(): void {}

  /** Stateless: nothing to restore. */
  restore(): void {}

  update(frame: Readonly<RigFrame>, out: RigPose): void {
    const camera = frame.camera?.camera;
    if (camera !== undefined) resolveFollowSettings(this.#settings, camera, "free");
    const yawDeg = camera?.yawDeg ?? 0;
    const pitchDeg = clamp(
      camera?.pitchDeg ?? 0,
      this.#settings.minPitchDeg,
      this.#settings.maxPitchDeg,
    );
    const yaw = degToRad(yawDeg);
    const pitch = degToRad(pitchDeg);
    const horizontal = Math.cos(pitch) * LOOK_DISTANCE;
    const own = frame.own;
    out.position.x = own.x;
    out.position.y = own.y;
    out.position.z = own.z;
    // Forward is the opposite of followPose's "back" direction (yaw 0 looks toward -Z).
    out.target.x = own.x - Math.sin(yaw) * horizontal;
    out.target.y = own.y - Math.sin(pitch) * LOOK_DISTANCE;
    out.target.z = own.z - Math.cos(yaw) * horizontal;
    out.fovDeg = DEFAULTS.fovDeg;
    out.near = DEFAULTS.near;
    out.far = DEFAULTS.far;
    out.rollDeg = 0;
    out.yawDeg = yawDeg;
    out.pitchDeg = pitchDeg;
    out.distance = LOOK_DISTANCE;
  }
}
