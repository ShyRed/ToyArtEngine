/**
 * The orthographic views of the procgen preview (DEV-24, M11 §14.1, ADR 0081): a fixed 3/4 view
 * (yaw 45°, pitch 30°) for meshes and a top view for step Recipes and scatter points, and the
 * placement math shared by framing and the rasterizer.
 *
 * Yaw follows the core convention: a camera at yaw ψ looks toward (−sin ψ, 0, −cos ψ).
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";

/** Camera yaw of the 3/4 view, degrees. */
export const THREE_QUARTER_YAW_DEG = 45;
/** Camera pitch (downward) of the 3/4 view, degrees. */
export const THREE_QUARTER_PITCH_DEG = 30;
/** Empty border around the framed bounds, as a fraction of the cell (each side). TUNED. */
export const FRAME_MARGIN = 0.08;

/** Which view a preview cell uses. */
export type PreviewViewKind = "three-quarter" | "top";

/** An orthographic camera: unit right, up and forward (into the screen) axes. */
export interface PreviewCamera {
  readonly yawDeg: number;
  readonly right: Vec3;
  readonly up: Vec3;
  readonly forward: Vec3;
}

/** One placed instance: position (meters), yaw about +Y (radians) and uniform scale. */
export interface Placement {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
}

/** The identity placement (a single mesh at the origin). */
export const ORIGIN_PLACEMENT: Placement = Object.freeze({ x: 0, y: 0, z: 0, yaw: 0, scale: 1 });

function cross(a: Vec3, b: Vec3): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

/** The camera of a view: the 3/4 view, or straight down with north (−Z) up. */
export function previewCamera(kind: PreviewViewKind): PreviewCamera {
  const yawDeg = kind === "top" ? 0 : THREE_QUARTER_YAW_DEG;
  const pitchDeg = kind === "top" ? 90 : THREE_QUARTER_PITCH_DEG;
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;
  // The camera sits along the backward direction (sin ψ, 0, cos ψ), raised by the pitch.
  const forward = {
    x: -Math.sin(yaw) * Math.cos(pitch),
    y: -Math.sin(pitch),
    z: -Math.cos(yaw) * Math.cos(pitch),
  };
  const right = { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) };
  return { yawDeg, right, up: cross(right, forward), forward };
}

/** Writes a point of mesh space placed by `placement` into `out` (rotate about +Y, scale, move). */
export function placePoint(
  out: { x: number; y: number; z: number },
  placement: Placement,
  x: number,
  y: number,
  z: number,
): void {
  const cos = Math.cos(placement.yaw);
  const sin = Math.sin(placement.yaw);
  out.x = (cos * x + sin * z) * placement.scale + placement.x;
  out.y = y * placement.scale + placement.y;
  out.z = (-sin * x + cos * z) * placement.scale + placement.z;
}

/** Screen-space extent of a scene in camera units (right and up), for framing. */
export interface ViewExtent {
  readonly minRight: number;
  readonly maxRight: number;
  readonly minUp: number;
  readonly maxUp: number;
  readonly minDepth: number;
  readonly maxDepth: number;
}

/** Accumulates the projected corners of placed bounds into a {@link ViewExtent}. */
export class ExtentBuilder {
  #minRight = Infinity;
  #maxRight = -Infinity;
  #minUp = Infinity;
  #maxUp = -Infinity;
  #minDepth = Infinity;
  #maxDepth = -Infinity;
  readonly #point = { x: 0, y: 0, z: 0 };

  constructor(private readonly camera: PreviewCamera) {}

  /** Adds the 8 corners of `bounds` placed by `placement`. */
  addBounds(bounds: { readonly min: Vec3; readonly max: Vec3 }, placement: Placement): void {
    for (let corner = 0; corner < 8; corner++) {
      placePoint(
        this.#point,
        placement,
        corner & 1 ? bounds.max.x : bounds.min.x,
        corner & 2 ? bounds.max.y : bounds.min.y,
        corner & 4 ? bounds.max.z : bounds.min.z,
      );
      this.#add(this.#point);
    }
  }

  #add(point: Vec3): void {
    const { right, up, forward } = this.camera;
    const r = point.x * right.x + point.y * right.y + point.z * right.z;
    const u = point.x * up.x + point.y * up.y + point.z * up.z;
    const d = point.x * forward.x + point.y * forward.y + point.z * forward.z;
    this.#minRight = Math.min(this.#minRight, r);
    this.#maxRight = Math.max(this.#maxRight, r);
    this.#minUp = Math.min(this.#minUp, u);
    this.#maxUp = Math.max(this.#maxUp, u);
    this.#minDepth = Math.min(this.#minDepth, d);
    this.#maxDepth = Math.max(this.#maxDepth, d);
  }

  /** The extent; an empty scene gives a 1 m square around the origin. */
  build(): ViewExtent {
    if (this.#minRight > this.#maxRight) {
      return { minRight: -0.5, maxRight: 0.5, minUp: -0.5, maxUp: 0.5, minDepth: 0, maxDepth: 1 };
    }
    return {
      minRight: this.#minRight,
      maxRight: this.#maxRight,
      minUp: this.#minUp,
      maxUp: this.#maxUp,
      minDepth: this.#minDepth,
      maxDepth: this.#maxDepth,
    };
  }
}

/** Pixels per meter and the screen center that fit `extent` into a `size` px square. */
export function frameExtent(
  extent: ViewExtent,
  size: number,
): { readonly scale: number; readonly centerRight: number; readonly centerUp: number } {
  const width = Math.max(extent.maxRight - extent.minRight, 1e-3);
  const height = Math.max(extent.maxUp - extent.minUp, 1e-3);
  const usable = size * (1 - 2 * FRAME_MARGIN);
  return {
    scale: usable / Math.max(width, height),
    centerRight: (extent.minRight + extent.maxRight) / 2,
    centerUp: (extent.minUp + extent.maxUp) / 2,
  };
}
