/**
 * View Override math (M08 contract §8.1): a camera pose render draws through instead of the used
 * camera (the editor camera). Pure: it writes three.js camera fields through structural types and
 * never reads Component data.
 *
 * Conventions follow the camera rigs (core yaw convention, `three_quarter_pose.ts`): at yaw 0 the
 * view looks toward −Z, positive yaw turns counterclockwise seen from above, and pitch is the angle
 * of the view direction below the horizon (90 looks straight down, −Y). The orientation is
 * `yaw about +Y` after `−pitch about +X`, so straight-down views have no `lookAt` singularity.
 *
 * @module
 */

import { degToRad, type Vec3 } from "@toyart/core";
import type { ViewOverride } from "../renderer.ts";

/** The camera members a perspective View Override writes. */
export interface PerspectiveViewTarget {
  readonly position: Vec3;
  readonly quaternion: { set(x: number, y: number, z: number, w: number): unknown };
  fov: number;
  aspect: number;
  near: number;
  far: number;
  updateProjectionMatrix(): void;
  updateMatrixWorld(force?: boolean): void;
}

/** The camera members an orthographic View Override writes. */
export interface OrthographicViewTarget {
  readonly position: Vec3;
  readonly quaternion: { set(x: number, y: number, z: number, w: number): unknown };
  left: number;
  right: number;
  top: number;
  bottom: number;
  near: number;
  far: number;
  updateProjectionMatrix(): void;
  updateMatrixWorld(force?: boolean): void;
}

/** Smallest and largest perspective field of view (degrees). */
const MIN_FOV_DEG = 1;
const MAX_FOV_DEG = 170;
/** Smallest near plane and orthographic height (metres). */
const MIN_NEAR_M = 0.001;
const MIN_ORTHO_HEIGHT_M = 0.01;

/** `value` when finite, else `fallback`. */
function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

/** The view with every number made usable (finite, near > 0, far > near, fov and height > 0). */
export function sanitizeView(view: ViewOverride): ViewOverride {
  const near = Math.max(finite(view.near, 0.1), MIN_NEAR_M);
  const far = Math.max(finite(view.far, 1000), near * 1.001);
  return {
    position: {
      x: finite(view.position.x, 0),
      y: finite(view.position.y, 0),
      z: finite(view.position.z, 0),
    },
    yawDeg: finite(view.yawDeg, 0),
    pitchDeg: finite(view.pitchDeg, 0),
    projection: view.projection === "orthographic" ? "orthographic" : "perspective",
    fovDeg: Math.min(Math.max(finite(view.fovDeg, 50), MIN_FOV_DEG), MAX_FOV_DEG),
    orthoHeight: Math.max(finite(view.orthoHeight, 10), MIN_ORTHO_HEIGHT_M),
    near,
    far,
  };
}

/** Writes the camera orientation of a yaw and pitch (see the module doc) into `target`. */
export function setViewQuaternion(
  target: { set(x: number, y: number, z: number, w: number): unknown },
  yawDeg: number,
  pitchDeg: number,
): void {
  const halfYaw = degToRad(yawDeg) / 2;
  const halfPitch = -degToRad(pitchDeg) / 2;
  const sy = Math.sin(halfYaw);
  const cy = Math.cos(halfYaw);
  const sx = Math.sin(halfPitch);
  const cx = Math.cos(halfPitch);
  // qY(yaw) · qX(−pitch)
  target.set(cy * sx, sy * cx, -sy * sx, cy * cx);
}

/** The unit view direction of a yaw and pitch into `out`. */
export function viewDirection(out: Vec3, yawDeg: number, pitchDeg: number): Vec3 {
  const yaw = degToRad(yawDeg);
  const pitch = degToRad(pitchDeg);
  out.x = -Math.sin(yaw) * Math.cos(pitch);
  out.y = -Math.sin(pitch);
  out.z = -Math.cos(yaw) * Math.cos(pitch);
  return out;
}

/** Places a perspective camera for `view` (already sanitized) at `aspect`, origin-relative. */
export function applyPerspectiveView(
  camera: PerspectiveViewTarget,
  view: ViewOverride,
  aspect: number,
  origin: Readonly<Vec3>,
): void {
  camera.position.x = view.position.x - origin.x;
  camera.position.y = view.position.y - origin.y;
  camera.position.z = view.position.z - origin.z;
  setViewQuaternion(camera.quaternion, view.yawDeg, view.pitchDeg);
  camera.fov = view.fovDeg;
  camera.aspect = aspect;
  camera.near = view.near;
  camera.far = view.far;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
}

/** Places an orthographic camera for `view` (already sanitized) at `aspect`, origin-relative. */
export function applyOrthographicView(
  camera: OrthographicViewTarget,
  view: ViewOverride,
  aspect: number,
  origin: Readonly<Vec3>,
): void {
  camera.position.x = view.position.x - origin.x;
  camera.position.y = view.position.y - origin.y;
  camera.position.z = view.position.z - origin.z;
  setViewQuaternion(camera.quaternion, view.yawDeg, view.pitchDeg);
  const halfHeight = view.orthoHeight / 2;
  const halfWidth = halfHeight * (aspect > 0 ? aspect : 1);
  camera.left = -halfWidth;
  camera.right = halfWidth;
  camera.top = halfHeight;
  camera.bottom = -halfHeight;
  camera.near = view.near;
  camera.far = view.far;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
}

/** What {@link viewOfGameCamera} reads of the drawn game camera. */
export interface GameCameraView {
  /** The camera's origin-relative position (after shake). */
  readonly position: Readonly<Vec3>;
  readonly yawDeg: number;
  readonly pitchDeg: number;
  readonly fovDeg: number;
  readonly near: number;
  readonly far: number;
  /** Distance to the look-at point (m): the orthographic height of the same framing. */
  readonly viewDistance: number;
}

/**
 * The game camera's view as a `ViewOverride` (`currentView()` without an override): the absolute
 * position, yaw and pitch of the rig, the field of view, and the visible height at the look-at
 * distance as `orthoHeight`, so the editor camera can start from the same framing.
 */
export function viewOfGameCamera(camera: GameCameraView, origin: Readonly<Vec3>): ViewOverride {
  return {
    position: {
      x: camera.position.x + origin.x,
      y: camera.position.y + origin.y,
      z: camera.position.z + origin.z,
    },
    yawDeg: camera.yawDeg,
    pitchDeg: camera.pitchDeg,
    projection: "perspective",
    fovDeg: camera.fovDeg,
    orthoHeight: Math.max(2 * camera.viewDistance * Math.tan(degToRad(camera.fovDeg) / 2), 0.01),
    near: camera.near,
    far: camera.far,
  };
}
