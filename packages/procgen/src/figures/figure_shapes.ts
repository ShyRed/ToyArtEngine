/**
 * The rounded shapes Toy Figures are made of (M21 contract §15.1): spheres, ellipsoids, capsules
 * between two points and superellipse bodies, all lathes (M11 mesh ops) tessellated by the
 * figure's detail level. Pure.
 *
 * @module
 */

import type { Quat, Vec2, Vec3 } from "@toyart/core";
import type { MeshData } from "../mesh/mesh_data.ts";
import { transformMesh } from "../mesh/mesh_ops.ts";
import { lathe } from "../mesh/primitives/lathe.ts";

/** Radial segments and sphere rings per figure detail 0–3 (TUNED against the triangle budgets). */
export const FIGURE_TESSELLATION: readonly { readonly segments: number; readonly rings: number }[] =
  Object.freeze([
    Object.freeze({ segments: 8, rings: 6 }),
    Object.freeze({ segments: 10, rings: 8 }),
    Object.freeze({ segments: 12, rings: 10 }),
    Object.freeze({ segments: 16, rings: 12 }),
  ]);

/** How finely one figure is tessellated. */
export interface Tessellation {
  readonly segments: number;
  readonly rings: number;
}

/** Where a shape is painted: its Palette Slot and Material Family. */
export interface ShapePaint {
  readonly slot: string;
  readonly family: string;
}

/** A sphere of `radius` around `center` (`rings` profile steps, at least 4). */
export function sphereShape(
  paint: ShapePaint,
  tess: Tessellation,
  center: Vec3,
  radius: number,
  scale: Vec3 = { x: 1, y: 1, z: 1 },
): MeshData {
  const rings = Math.max(4, tess.rings);
  const profile: Vec2[] = [];
  for (let i = 0; i <= rings; i++) {
    const angle = (Math.PI * i) / rings;
    profile.push({ x: radius * Math.sin(angle), y: radius - radius * Math.cos(angle) });
  }
  const mesh = lathe({ ...paint, profile, segments: tess.segments });
  return transformMesh(mesh, {
    scale,
    position: { x: center.x, y: center.y - radius * scale.y, z: center.z },
  });
}

/**
 * A capsule of `radius` from `from` to `to` (hemispherical ends centred on both points). `rings`
 * is split over the two caps.
 */
export function capsuleShape(
  paint: ShapePaint,
  tess: Tessellation,
  from: Vec3,
  to: Vec3,
  radius: number,
): MeshData {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  const length = Math.hypot(dx, dy, dz);
  const cap = Math.max(2, Math.floor(tess.rings / 2));
  const profile: Vec2[] = [];
  for (let i = 0; i <= cap; i++) {
    const angle = (Math.PI / 2) * (i / cap);
    profile.push({ x: radius * Math.sin(angle), y: radius - radius * Math.cos(angle) });
  }
  for (let i = 0; i <= cap; i++) {
    const angle = Math.PI / 2 + (Math.PI / 2) * (i / cap);
    profile.push({
      x: radius * Math.sin(angle),
      y: radius + length - radius * Math.cos(angle),
    });
  }
  const mesh = lathe({ ...paint, profile: dedupe(profile), segments: tess.segments });
  const direction = length > 1e-9
    ? { x: dx / length, y: dy / length, z: dz / length }
    : { x: 0, y: 1, z: 0 };
  // The lathe starts radius below its first centre: shift it back along the axis.
  return transformMesh(mesh, {
    rotation: rotationFromUp(direction),
    position: {
      x: from.x - direction.x * radius,
      y: from.y - direction.y * radius,
      z: from.z - direction.z * radius,
    },
  });
}

/**
 * A closed superellipse body standing on `bottom` with height `height` and widest radius
 * `radius`: `exponent` 2 is an egg-free ellipse, higher is boxier; `taper` (0–0.4) narrows the
 * top. `depth` scales z (a slightly flat torso).
 */
export function bodyShape(
  paint: ShapePaint,
  tess: Tessellation,
  options: {
    readonly bottom: number;
    readonly height: number;
    readonly radius: number;
    readonly exponent: number;
    readonly taper: number;
    readonly depth: number;
  },
): MeshData {
  const steps = Math.max(5, tess.rings + 2);
  const profile: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = Math.abs(2 * t - 1);
    const round = Math.pow(Math.max(0, 1 - Math.pow(u, options.exponent)), 1 / options.exponent);
    const radius = i === 0 || i === steps ? 0 : options.radius * round * (1 - options.taper * t);
    profile.push({ x: radius, y: options.height * t });
  }
  const mesh = lathe({ ...paint, profile, segments: tess.segments });
  return transformMesh(mesh, {
    scale: { x: 1, y: 1, z: options.depth },
    position: { x: 0, y: options.bottom, z: 0 },
  });
}

/** A flat disc (a brim or a sole) of `radius` and `thickness` with rounded rims, centred at `center`. */
export function discShape(
  paint: ShapePaint,
  tess: Tessellation,
  center: Vec3,
  radius: number,
  thickness: number,
): MeshData {
  const half = thickness / 2;
  const profile: Vec2[] = [
    { x: 0, y: 0 },
    { x: radius - half, y: 0 },
    { x: radius, y: half },
    { x: radius - half, y: thickness },
    { x: 0, y: thickness },
  ];
  const mesh = lathe({ ...paint, profile, segments: tess.segments });
  return transformMesh(mesh, { position: { x: center.x, y: center.y - half, z: center.z } });
}

/** The rotation (quaternion xyzw) that turns +Y onto the unit vector `direction`. */
export function rotationFromUp(direction: Vec3): Quat {
  const dot = direction.y;
  if (dot > 1 - 1e-9) return { x: 0, y: 0, z: 0, w: 1 };
  if (dot < -1 + 1e-9) return { x: 1, y: 0, z: 0, w: 0 };
  // axis = up × direction = (dz, 0, −dx)
  const ax = direction.z, az = -direction.x;
  const w = 1 + dot;
  const length = Math.hypot(ax, az, w);
  return { x: ax / length, y: 0, z: az / length, w: w / length };
}

function dedupe(points: Vec2[]): Vec2[] {
  return points.filter((point, index) =>
    index === 0 ||
    Math.hypot(point.x - points[index - 1].x, point.y - points[index - 1].y) > 1e-9
  );
}
