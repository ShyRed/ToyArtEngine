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

/** TUNED: the default portrait size, px (`renderer.portrait`; `game.figures` uses the same). */
export const PORTRAIT_CAPTURE_SIZE_PX = 256;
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

/** The `faceQuad` of a generated figure (`GeneratedFigure.faceQuad` in `@toyart/procgen`). */
export interface PortraitFaceQuad {
  readonly center: readonly [number, number, number];
  readonly size: readonly [number, number];
}

/** As procgen's `faceQuadOf`: the face centre is this many head radii in front of the head … */
const FACE_DEPTH_HEAD_RADII = 0.97;
/** … and this many head radii below the head's centre. */
const FACE_DROP_HEAD_RADII = 0.08;

/** A figure's head in model space (rest pose): its centre and radius, metres. */
export interface FigureHead {
  readonly center: Vec3;
  readonly radius: number;
}

/**
 * The rest-pose head of a figure whose Face Decal sits at `faceQuad`: the inverse of procgen's
 * `faceQuadOf`. The decal is skinned to the head bone, so this is the head the bone carries.
 */
export function figureHeadOf(faceQuad: PortraitFaceQuad): FigureHead {
  const radius = faceQuad.center[2] / FACE_DEPTH_HEAD_RADII;
  return {
    center: {
      x: faceQuad.center[0],
      y: faceQuad.center[1] + radius * FACE_DROP_HEAD_RADII,
      z: 0,
    },
    radius,
  };
}

/**
 * The portrait view of a figure drawn unturned in its rest pose with its model origin at `at`
 * (World Position): framed on the head {@link figureHeadOf} finds.
 */
export function figurePortraitView(at: Readonly<Vec3>, faceQuad: PortraitFaceQuad): ViewOverride {
  const head = figureHeadOf(faceQuad);
  const center = { x: at.x + head.center.x, y: at.y + head.center.y, z: at.z + head.center.z };
  return portraitView(center, head.radius);
}
