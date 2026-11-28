/**
 * Step 2 input of the camera dispatcher (camera_rig.ts): the followed point. Split from
 * `camera_rig.ts` without behaviour change.
 *
 * The followed point is the `follow` Entity's interpolated slot position when it is drawn,
 * otherwise its live `transform.position`; a null or dead `follow` falls back to the camera's own
 * transform, then to the origin.
 *
 * @module
 */

import { type EntityId, type EntityWith, type Vec3, vec3, type World } from "@toyart/core";
import "../../components.ts";
import type { RigFrame } from "./rig_types.ts";

/** Where followed Entities are drawn (render sync's slots; structural, so tests can pass a stub). */
export interface DrawnPositions {
  slotOf(
    id: EntityId,
  ): { readonly worldPosition: Readonly<Vec3> } | undefined;
}

/** Fills the rig frame's followed point, followed Entity and the camera's own position. */
export function fillFollowedPoint(
  frame: RigFrame,
  used: EntityWith<"camera"> | undefined,
  world: World,
  drawn: DrawnPositions,
): void {
  frame.followedId = null;
  if (used === undefined) {
    vec3.set(frame.own, 0, 0, 0);
    vec3.set(frame.followed, 0, 0, 0);
    return;
  }
  if (used.transform !== undefined) vec3.copy(frame.own, used.transform.position);
  else vec3.set(frame.own, 0, 0, 0);
  const followId = used.camera.follow;
  if (followId !== null) {
    const followed = world.get(followId);
    if (followed !== undefined) {
      const slot = drawn.slotOf(followId);
      if (slot !== undefined) {
        frame.followedId = followId;
        vec3.copy(frame.followed, slot.worldPosition);
        return;
      }
      if (followed.transform !== undefined) {
        frame.followedId = followId;
        vec3.copy(frame.followed, followed.transform.position);
        return;
      }
    }
  }
  vec3.copy(frame.followed, frame.own);
}
