/**
 * Step 4–5 of the camera dispatcher (camera_rig.ts): trauma shake and zoom punch on top of the
 * displayed pose, the projection, and the three.js camera transform. Split from `camera_rig.ts`
 * without behaviour change. Nothing is written to Components (invariant P9).
 *
 * @module
 */

import { degToRad, type EntityWith, toOriginRelative, type Vec3, vec3 } from "@toyart/core";
import "../../components.ts";
import { traumaShake, zoomPunchFovScale } from "../../camera/shake.ts";
import { placeObject } from "../render_sync.ts";
import type { PerspectiveCamera } from "../three_types.ts";
import type { RigPose } from "./rig_types.ts";

/** Places the three.js camera for a displayed pose; caches the last applied projection. */
export class CameraPlacement {
  readonly #shake = { offset: vec3.create(), rollDeg: 0 };
  readonly #shaken: Vec3 = vec3.create();
  readonly #relative: Vec3 = vec3.create();
  #appliedFov = Number.NaN;
  #appliedNear = Number.NaN;
  #appliedFar = Number.NaN;

  /** Forces the projection to be re-applied on the next {@link apply}. */
  invalidateProjection(): void {
    this.#appliedFov = Number.NaN;
  }

  /** Shake, zoom punch, projection and the three.js camera transform. */
  apply(
    camera: PerspectiveCamera,
    displayed: Readonly<RigPose>,
    used: EntityWith<"camera"> | undefined,
    shakeScale: number,
    elapsed: number,
    origin: Readonly<Vec3>,
  ): void {
    const shake = this.#shake;
    traumaShake(shake, (used?.camera.trauma ?? 0) * shakeScale, elapsed, used?.id ?? 0);
    const fov = displayed.fovDeg * zoomPunchFovScale((used?.camera.zoomPunch ?? 0) * shakeScale);
    this.#applyProjection(camera, fov, displayed.near, displayed.far);

    // Camera-local shake axes: x right, y up, z back (core yaw convention).
    const yaw = degToRad(displayed.yawDeg);
    const offsetX = shake.offset.x * Math.cos(yaw) + shake.offset.z * Math.sin(yaw);
    const offsetY = shake.offset.y;
    const offsetZ = -shake.offset.x * Math.sin(yaw) + shake.offset.z * Math.cos(yaw);
    const shaken = this.#shaken;
    vec3.set(
      shaken,
      displayed.position.x + offsetX,
      displayed.position.y + offsetY,
      displayed.position.z + offsetZ,
    );
    placeObject(camera, shaken, origin);
    vec3.set(
      shaken,
      displayed.target.x + offsetX,
      displayed.target.y + offsetY,
      displayed.target.z + offsetZ,
    );
    toOriginRelative(this.#relative, shaken, origin);
    camera.lookAt(this.#relative.x, this.#relative.y, this.#relative.z);
    const roll = displayed.rollDeg + shake.rollDeg;
    if (roll !== 0) camera.rotateZ(degToRad(roll));
  }

  #applyProjection(camera: PerspectiveCamera, fov: number, near: number, far: number): void {
    if (fov === this.#appliedFov && near === this.#appliedNear && far === this.#appliedFar) return;
    this.#appliedFov = fov;
    this.#appliedNear = near;
    this.#appliedFar = far;
    camera.fov = fov;
    camera.near = near;
    camera.far = far;
    camera.updateProjectionMatrix();
  }
}
