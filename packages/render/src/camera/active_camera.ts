/**
 * The used camera and its rig (REN-03, REN-06; M02 contract §8.3): pure and three-free, so
 * engine's glue Systems use the same rules as render.
 *
 * @module
 */

import type { ComponentData, EntityWith, Perspective, Query, World } from "@toyart/core";
import "@toyart/style";
import type { Camera } from "../components.ts";
import type { CameraRigName } from "./rig_defaults.ts";

/**
 * The Used Camera among `cameras` (CONTEXT.md): among those with `camera.active` the highest
 * priority, then the lowest id; undefined if none. Despite its name it does not return "an active
 * camera" but the one that is rendered (a rename to `selectUsedCamera` is noted for M03).
 */
export function selectActiveCamera(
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

/** One cached camera Query per World, so {@link activeCameraYawDeg} allocates nothing after its first call. */
const cameraQueries = new WeakMap<World, Query<"camera">>();

/**
 * World yaw (deg) the Used Camera looks along (see {@link selectActiveCamera}; not any active
 * camera): threeQuarter style.camera.yawDeg + yawDeg;
 * follow/orbit/free yawDeg; sideScroller 0. 0 without a camera. Allocation-free.
 */
export function activeCameraYawDeg(world: World): number {
  let query = cameraQueries.get(world);
  if (query === undefined) {
    query = world.query({ with: ["camera"] });
    cameraQueries.set(world, query);
  }
  const used = selectActiveCamera(query.entities);
  if (used === undefined) return 0;
  const rig = resolveCameraRig(used.camera, world.resource("perspective").current);
  switch (rig) {
    case "threeQuarter":
      return world.resource("style").preset.camera.yawDeg + used.camera.yawDeg;
    case "sideScroller":
      return 0;
    case "follow":
    case "orbit":
    case "free":
      return used.camera.yawDeg;
  }
}
