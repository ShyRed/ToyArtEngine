/**
 * The Used Camera and its rig (REN-03, REN-06; M02 contract §8.3, M03 §11.3): pure and three-free,
 * so engine's glue Systems use the same rules as render.
 *
 * `usedCameraYawDeg` reads `camera.yawDeg` from the Tick-evaluated Style Vector (`style.vector`),
 * so camera-relative movement stays deterministic while a style transition moves the yaw, and no
 * Tick System materializes `style.preset`. The M02 names `selectActiveCamera` and
 * `activeCameraYawDeg` stay as deprecated aliases until M04.
 *
 * @module
 */

import type { ComponentData, EntityWith, Perspective, Query, World } from "@toyart/core";
import { styleChannel } from "@toyart/style";
import type { Camera } from "../components.ts";
import type { CameraRigName } from "./rig_defaults.ts";

/**
 * The Used Camera among `cameras` (CONTEXT.md): among those with `camera.active` the highest
 * priority, then the lowest id; undefined if none.
 */
export function selectUsedCamera(
  cameras: readonly EntityWith<"camera">[],
): EntityWith<"camera"> | undefined {
  let chosen: EntityWith<"camera"> | undefined;
  for (let index = 0; index < cameras.length; index++) {
    const candidate = cameras[index];
    if (!candidate.camera.active) continue;
    if (
      chosen === undefined ||
      candidate.camera.priority > chosen.camera.priority ||
      (candidate.camera.priority === chosen.camera.priority && candidate.id < chosen.id)
    ) {
      chosen = candidate;
    }
  }
  return chosen;
}

/** Resolved rig of a camera (auto resolved from the Perspective). */
export function resolveCameraRig(
  camera: Readonly<ComponentData<typeof Camera>>,
  perspective: Perspective,
): CameraRigName {
  if (camera.rig !== "auto") return camera.rig;
  return perspective === "sideScroller" ? "sideScroller" : "threeQuarter";
}

/** One cached camera Query per World, so {@link usedCameraYawDeg} allocates nothing after its first call. */
const cameraQueries = new WeakMap<World, Query<"camera">>();

/** Offset of `camera.yawDeg` in the Style Vector (looked up on first use). */
let yawChannel = -1;

/**
 * World yaw (deg) the Used Camera looks along (see {@link selectUsedCamera}): threeQuarter
 * `camera.yawDeg` of the Tick-evaluated Style Vector + the camera's `yawDeg`; follow/orbit/free
 * the camera's `yawDeg`; sideScroller 0. 0 without a camera. Allocation-free after the first call.
 */
export function usedCameraYawDeg(world: World): number {
  let query = cameraQueries.get(world);
  if (query === undefined) {
    query = world.query({ with: ["camera"] });
    cameraQueries.set(world, query);
  }
  const used = selectUsedCamera(query.entities);
  if (used === undefined) return 0;
  const rig = resolveCameraRig(used.camera, world.resource("perspective").current);
  switch (rig) {
    case "threeQuarter": {
      if (yawChannel < 0) yawChannel = styleChannel("camera.yawDeg");
      return world.resource("style").vector[yawChannel] + used.camera.yawDeg;
    }
    case "sideScroller":
      return 0;
    case "follow":
    case "orbit":
    case "free":
      return used.camera.yawDeg;
  }
}

/** @deprecated Use {@link selectUsedCamera} (M03 §11.3); kept until M04. */
export const selectActiveCamera: typeof selectUsedCamera = selectUsedCamera;

/** @deprecated Use {@link usedCameraYawDeg} (M03 §11.3); kept until M04. */
export const activeCameraYawDeg: typeof usedCameraYawDeg = usedCameraYawDeg;
