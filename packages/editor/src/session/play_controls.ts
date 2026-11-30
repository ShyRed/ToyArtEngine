/**
 * Play controls in Edit Mode (EDT-02, M08 §4.2, §4.3, §8.2): the "play from here" point and the
 * bounds the camera frames.
 *
 * @module
 */

import type { Vec3, World } from "@toyart/core";
import { forwardOf } from "../camera/camera_math.ts";
import type { EditorRenderSeams, ViewOverride } from "../host.ts";
import { entityByUid } from "../commands/entity_values.ts";

/** Distance in front of the editor camera used when nothing is under its centre (TUNED). */
export const PLAY_FROM_HERE_FALLBACK_M = 10;

/** Half size of the box framed around a single position (Entities have no bounds in data). */
const POINT_HALF_SIZE_M = 1;

/** The point under the canvas centre, else {@link PLAY_FROM_HERE_FALLBACK_M} in front of `view`. */
export function playFromHerePoint(
  renderer: EditorRenderSeams,
  canvasSize: { readonly width: number; readonly height: number },
  view: ViewOverride,
): Vec3 {
  const hit = renderer.pick?.(canvasSize.width / 2, canvasSize.height / 2) ?? null;
  if (hit !== null) return { ...hit.point };
  const f = forwardOf(view);
  const d = PLAY_FROM_HERE_FALLBACK_M;
  return {
    x: view.position.x + f.x * d,
    y: view.position.y + f.y * d,
    z: view.position.z + f.z * d,
  };
}

/** The box around the positions of `uids` (each grown by 1 m), or null when none has a transform. */
export function selectionBounds(
  world: World,
  uids: readonly string[],
): { readonly min: Vec3; readonly max: Vec3 } | null {
  const points = uids
    .map((uid) => entityByUid(world, uid)?.transform?.position)
    .filter((point) => point !== undefined);
  return boundsOf(points);
}

/** The box of the Level: `settings.bounds`, else every Entity's position. */
export function levelBounds(
  world: World,
  bounds: { readonly min: Vec3; readonly max: Vec3 } | undefined,
): { readonly min: Vec3; readonly max: Vec3 } | null {
  if (bounds !== undefined) return bounds;
  const points = world.entities.map((entity) => entity.transform?.position).filter((point) =>
    point !== undefined
  );
  return boundsOf(points);
}

function boundsOf(points: readonly Vec3[]): { readonly min: Vec3; readonly max: Vec3 } | null {
  if (points.length === 0) return null;
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const point of points) {
    for (const axis of ["x", "y", "z"] as const) {
      min[axis] = Math.min(min[axis], point[axis] - POINT_HALF_SIZE_M);
      max[axis] = Math.max(max[axis], point[axis] + POINT_HALF_SIZE_M);
    }
  }
  return { min, max };
}
