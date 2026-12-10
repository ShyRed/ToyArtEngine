/**
 * The head-and-shoulders framing of Toy Figure portraits (UI-24, M22 contract §15.2): the
 * perspective {@link ViewOverride} a portrait capture draws through, looking at the figure's face
 * from slightly above. Pure: the backend's thumbnail renderer gives it the head bone's World
 * Position, the head's radius and the figure's yaw.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type { ViewOverride } from "../renderer.ts";

/** TUNED: the portrait camera's vertical field of view. */
export const PORTRAIT_FOV_DEG = 24;
/** TUNED: the camera looks down at the face by this angle below the horizon. */
export const PORTRAIT_PITCH_DEG = 8;
/** TUNED: the framed height in head radii (the head plus the shoulders below it). */
export const PORTRAIT_FRAME_HEAD_RADII = 3.2;
/** TUNED: the frame's centre sits this many head radii below the head's centre (shoulders). */
export const PORTRAIT_CENTER_DROP_HEAD_RADII = 0.45;

/**
 * The portrait view of a head at `head` (World Position, metres) with radius `headRadius`, on a
 * figure turned by `figureYawDeg` (core yaw convention; figures are built facing +Z, so yaw 0
 * puts the camera on the +Z side looking toward −Z).
 */
export function portraitView(
  head: Readonly<Vec3>,
  headRadius: number,
  figureYawDeg = 0,
): ViewOverride {
  const radius = Math.max(headRadius, 1e-3);
  const frameHeight = radius * PORTRAIT_FRAME_HEAD_RADII;
  const distance = frameHeight / 2 / Math.tan((PORTRAIT_FOV_DEG * Math.PI) / 360);
  const pitch = (PORTRAIT_PITCH_DEG * Math.PI) / 180;
  const yaw = (figureYawDeg * Math.PI) / 180;
  const target = { x: head.x, y: head.y - radius * PORTRAIT_CENTER_DROP_HEAD_RADII, z: head.z };
  const horizontal = distance * Math.cos(pitch);
  // Core yaw: yaw 0 looks toward −Z; the camera sits behind its view direction (+Z at yaw 0).
  const position = {
    x: target.x + horizontal * Math.sin(yaw),
    y: target.y + distance * Math.sin(pitch),
    z: target.z + horizontal * Math.cos(yaw),
  };
  return {
    position,
    yawDeg: figureYawDeg,
    pitchDeg: PORTRAIT_PITCH_DEG,
    projection: "perspective",
    fovDeg: PORTRAIT_FOV_DEG,
    orthoHeight: frameHeight,
    near: Math.max(distance - radius * 4, 0.01),
    far: distance + radius * 4,
  };
}
