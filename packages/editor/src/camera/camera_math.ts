/**
 * Editor camera math (EDT-15, M08 §8.2): pure functions on a View Override pose. Angles follow
 * the View Override convention: yaw 0 looks along −Z, positive yaw turns toward −X (counter-
 * clockwise seen from +Y), pitch is the angle below the horizon (90 looks straight down), as in
 * render's `viewDirection`.
 *
 * @module
 */

import type { Perspective, Vec3 } from "@toyart/core";
import type { ViewOverride } from "../host.ts";

/** Fly speed in m/s (Shift: ×{@link FLY_FAST_FACTOR}). TUNED. */
export const FLY_SPEED_M_S = 8;
/** Fly speed factor while Shift is held. */
export const FLY_FAST_FACTOR = 3;
/** Look sensitivity in degrees per CSS px. TUNED. */
export const LOOK_DEG_PER_PX = 0.2;
/** Margin added around framed bounds (20 %). */
export const FRAME_MARGIN = 0.2;
/** Pitch limit of look and orbit (degrees). */
const PITCH_LIMIT_DEG = 89.9;

const RAD = Math.PI / 180;

/** The preset views of §8.2. */
export type CameraPreset = "perspective" | "top" | "side" | "front";

/** Unit vector the view looks along. */
export function forwardOf(view: Pick<ViewOverride, "yawDeg" | "pitchDeg">): Vec3 {
  const yaw = view.yawDeg * RAD;
  const pitch = view.pitchDeg * RAD;
  return {
    x: -Math.sin(yaw) * Math.cos(pitch),
    y: -Math.sin(pitch),
    z: -Math.cos(yaw) * Math.cos(pitch),
  };
}

/** Unit vector to the view's right (horizontal). */
export function rightOf(view: Pick<ViewOverride, "yawDeg">): Vec3 {
  const yaw = view.yawDeg * RAD;
  return { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) };
}

/** Unit vector up in screen space. */
export function upOf(view: Pick<ViewOverride, "yawDeg" | "pitchDeg">): Vec3 {
  const f = forwardOf(view);
  const r = rightOf(view);
  return { x: r.y * f.z - r.z * f.y, y: r.z * f.x - r.x * f.z, z: r.x * f.y - r.y * f.x };
}

/** Yaw and pitch (degrees) of a direction. */
export function anglesOf(direction: Vec3): { readonly yawDeg: number; readonly pitchDeg: number } {
  const length = Math.hypot(direction.x, direction.y, direction.z) || 1;
  const pitch = Math.asin(Math.max(-1, Math.min(1, -direction.y / length)));
  const yaw = Math.atan2(-direction.x, -direction.z);
  return { yawDeg: yaw / RAD + 0, pitchDeg: pitch / RAD + 0 };
}

const clampPitch = (pitch: number) => Math.max(-PITCH_LIMIT_DEG, Math.min(PITCH_LIMIT_DEG, pitch));

/** Turns the view by a mouse delta in CSS px (right drag). */
export function look(view: ViewOverride, dx: number, dy: number): ViewOverride {
  return {
    ...view,
    yawDeg: view.yawDeg - dx * LOOK_DEG_PER_PX,
    pitchDeg: clampPitch(view.pitchDeg + dy * LOOK_DEG_PER_PX),
  };
}

/** Moves the view by fly input (−1..1 per axis: right, up, forward) over `seconds`. */
export function fly(
  view: ViewOverride,
  input: { readonly right: number; readonly up: number; readonly forward: number },
  seconds: number,
  fast: boolean,
): ViewOverride {
  const speed = FLY_SPEED_M_S * (fast ? FLY_FAST_FACTOR : 1) * seconds;
  const f = forwardOf(view);
  const r = rightOf(view);
  return {
    ...view,
    position: {
      x: view.position.x + (r.x * input.right + f.x * input.forward) * speed,
      y: view.position.y + (input.up + r.y * input.right + f.y * input.forward) * speed,
      z: view.position.z + (r.z * input.right + f.z * input.forward) * speed,
    },
  };
}

/** Metres one CSS px covers at `distance` in front of the view. */
export function metresPerPixel(
  view: ViewOverride,
  viewportHeight: number,
  distance: number,
): number {
  const height = view.projection === "orthographic"
    ? view.orthoHeight
    : 2 * Math.max(distance, view.near) * Math.tan((view.fovDeg * RAD) / 2);
  return height / Math.max(1, viewportHeight);
}

/** Pans by a mouse delta (middle drag): the scene follows the pointer at `distance`. */
export function pan(
  view: ViewOverride,
  dx: number,
  dy: number,
  viewportHeight: number,
  distance: number,
): ViewOverride {
  const scale = metresPerPixel(view, viewportHeight, distance);
  const r = rightOf(view);
  const u = upOf(view);
  return {
    ...view,
    position: {
      x: view.position.x - (r.x * dx - u.x * dy) * scale,
      y: view.position.y - (r.y * dx - u.y * dy) * scale,
      z: view.position.z - (r.z * dx - u.z * dy) * scale,
    },
  };
}

/**
 * Dollies toward `direction` (the ray under the cursor) by wheel `steps` (positive = toward):
 * perspective moves `distance × 0.15` per step; orthographic zooms the visible height.
 */
export function dolly(
  view: ViewOverride,
  steps: number,
  direction: Vec3,
  distance: number,
): ViewOverride {
  if (view.projection === "orthographic") {
    return { ...view, orthoHeight: Math.max(0.1, view.orthoHeight * Math.pow(0.87, steps)) };
  }
  const length = Math.hypot(direction.x, direction.y, direction.z) || 1;
  const move = Math.max(0.5, distance) * 0.15 * steps / length;
  return {
    ...view,
    position: {
      x: view.position.x + direction.x * move,
      y: view.position.y + direction.y * move,
      z: view.position.z + direction.z * move,
    },
  };
}

/** Orbits around `pivot` by a mouse delta (Alt + left drag), keeping the distance. */
export function orbit(view: ViewOverride, pivot: Vec3, dx: number, dy: number): ViewOverride {
  const offset = {
    x: view.position.x - pivot.x,
    y: view.position.y - pivot.y,
    z: view.position.z - pivot.z,
  };
  const distance = Math.hypot(offset.x, offset.y, offset.z) || 1;
  const turned = look(view, dx, dy);
  const f = forwardOf(turned);
  return {
    ...turned,
    position: {
      x: pivot.x - f.x * distance,
      y: pivot.y - f.y * distance,
      z: pivot.z - f.z * distance,
    },
  };
}

/** A view framing the box `min`..`max` with {@link FRAME_MARGIN}, keeping direction and projection. */
export function frameBounds(view: ViewOverride, min: Vec3, max: Vec3): ViewOverride {
  const center = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 };
  const radius = Math.max(0.5, Math.hypot(max.x - min.x, max.y - min.y, max.z - min.z) / 2) *
    (1 + FRAME_MARGIN);
  const f = forwardOf(view);
  const distance = view.projection === "orthographic"
    ? radius * 4
    : radius / Math.sin((view.fovDeg * RAD) / 2);
  return {
    ...view,
    orthoHeight: view.projection === "orthographic" ? radius * 2 : view.orthoHeight,
    position: {
      x: center.x - f.x * distance,
      y: center.y - f.y * distance,
      z: center.z - f.z * distance,
    },
  };
}

/** Distance from the orthographic camera to its target in the preset views. */
const PRESET_DISTANCE_M = 100;

/**
 * A preset view centred on `target` showing `height` metres: Top looks −Y, Side looks −Z, Front
 * looks −X (all orthographic); "perspective" switches projection, keeping the pose.
 */
export function presetView(
  view: ViewOverride,
  preset: CameraPreset,
  target: Vec3,
  height: number,
): ViewOverride {
  if (preset === "perspective") return { ...view, projection: "perspective" };
  const pose = preset === "top"
    ? { yawDeg: 0, pitchDeg: 90, offset: { x: 0, y: PRESET_DISTANCE_M, z: 0 } }
    : preset === "side"
    ? { yawDeg: 0, pitchDeg: 0, offset: { x: 0, y: 0, z: PRESET_DISTANCE_M } }
    : { yawDeg: 90, pitchDeg: 0, offset: { x: PRESET_DISTANCE_M, y: 0, z: 0 } };
  return {
    ...view,
    projection: "orthographic",
    yawDeg: pose.yawDeg,
    pitchDeg: pose.pitchDeg,
    orthoHeight: Math.max(0.1, height),
    far: Math.max(view.far, PRESET_DISTANCE_M * 4),
    position: {
      x: target.x + pose.offset.x,
      y: target.y + pose.offset.y,
      z: target.z + pose.offset.z,
    },
  };
}

/** Toggles perspective and orthographic (Numpad 5), keeping the visible height at `distance`. */
export function toggleProjection(view: ViewOverride, distance: number): ViewOverride {
  if (view.projection === "perspective") {
    const height = 2 * Math.max(distance, view.near) * Math.tan((view.fovDeg * RAD) / 2);
    return { ...view, projection: "orthographic", orthoHeight: height };
  }
  return { ...view, projection: "perspective" };
}

/**
 * The first view of an Edit State (§8.2): `sideScroller` → Side orthographic centred where the
 * game camera looks at z = 0 with the same visible height; otherwise the game camera's pose, in
 * perspective for `full3d`.
 */
export function initialView(gameView: ViewOverride, perspective: Perspective): ViewOverride {
  if (perspective !== "sideScroller") {
    return perspective === "full3d" ? { ...gameView, projection: "perspective" } : gameView;
  }
  const f = forwardOf(gameView);
  const t = Math.abs(f.z) > 1e-6 ? -gameView.position.z / f.z : 10;
  const distance = t > 0 ? t : 10;
  const target = {
    x: gameView.position.x + f.x * distance,
    y: gameView.position.y + f.y * distance,
    z: 0,
  };
  const height = gameView.projection === "orthographic"
    ? gameView.orthoHeight
    : 2 * distance * Math.tan((gameView.fovDeg * RAD) / 2);
  return presetView(gameView, "side", target, height);
}

/** The default pose when render reports no view (before the first Frame). */
export const FALLBACK_VIEW: ViewOverride = {
  position: { x: 0, y: 8, z: 14 },
  yawDeg: 0,
  pitchDeg: 30,
  projection: "perspective",
  fovDeg: 50,
  orthoHeight: 10,
  near: 0.1,
  far: 1000,
};

/**
 * Projects a World point through `view` onto a `width` × `height` CSS px viewport (top-left origin),
 * as render draws the View Override; null behind the camera (perspective) or for an empty viewport.
 * The editor draws its gizmos with this, so they follow a camera move in the same Frame instead of
 * waiting for render's next projection snapshot.
 */
export function projectThroughView(
  view: ViewOverride,
  point: Vec3,
  width: number,
  height: number,
): { readonly x: number; readonly y: number } | null {
  if (!(width > 0) || !(height > 0)) return null;
  const f = forwardOf(view);
  const r = rightOf(view);
  const u = upOf(view);
  const dx = point.x - view.position.x;
  const dy = point.y - view.position.y;
  const dz = point.z - view.position.z;
  const right = dx * r.x + dy * r.y + dz * r.z;
  const up = dx * u.x + dy * u.y + dz * u.z;
  const depth = dx * f.x + dy * f.y + dz * f.z;
  const aspect = width / height;
  let halfHeight: number;
  if (view.projection === "orthographic") {
    halfHeight = view.orthoHeight / 2;
  } else {
    if (depth <= view.near) return null;
    halfHeight = depth * Math.tan((view.fovDeg * RAD) / 2);
  }
  const ndcX = right / (halfHeight * aspect);
  const ndcY = up / halfHeight;
  return { x: ((ndcX + 1) / 2) * width, y: ((1 - ndcY) / 2) * height };
}
