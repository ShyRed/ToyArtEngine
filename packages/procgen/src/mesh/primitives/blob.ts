/**
 * Primitive `blob` (PROC-05; M11 contract §3.3): an icosphere displaced by seeded value noise,
 * pivot bottom-center. Canopies, bushes, rocks and pebbles are blobs.
 *
 * @module
 */

import type { Seed, Vec3 } from "@toyart/core";
import { normalize } from "../affine.ts";
import { MeshBuilder } from "../mesh_builder.ts";
import type { MeshData } from "../mesh_data.ts";
import { valueNoise3 } from "../noise.ts";
import {
  PRIMITIVE_DEFAULTS,
  type PrimitiveBase,
  requireInteger,
  requireNonNegative,
  requirePositive,
} from "./primitive_common.ts";

/** Options of {@link blob}. */
export interface BlobOptions extends PrimitiveBase {
  readonly radius: number;
  /** Displacement in units of radius (0 = a sphere). */
  readonly noise: number;
  readonly seed: Seed;
  /** Icosphere subdivisions: 1 = 80, 2 = 320, 3 = 1280 triangles. Default 2. */
  readonly detail?: 1 | 2 | 3;
  /** Per-axis stretch. */
  readonly stretch?: Vec3;
  /** Duplicates vertices per face for faceted rocks. */
  readonly flatShaded?: boolean;
}

/** Lumps per radius of the displacement noise. */
const NOISE_FREQUENCY = 1.7;

/** A noisy sphere of `radius`, stretched per axis, resting on y = 0. */
export function blob(o: BlobOptions): MeshData {
  requirePositive("blob", "radius", o.radius);
  requireNonNegative("blob", "noise", o.noise);
  const detail = o.detail ?? PRIMITIVE_DEFAULTS.blobDetail;
  requireInteger("blob", "detail", detail, 1, 3);
  const stretch = o.stretch ?? { x: 1, y: 1, z: 1 };
  requirePositive("blob", "stretch.x", stretch.x);
  requirePositive("blob", "stretch.y", stretch.y);
  requirePositive("blob", "stretch.z", stretch.z);
  const { directions, triangles } = icosphere(detail);
  const points = directions.map((d) => {
    const lump = valueNoise3(
      o.seed,
      d.x * NOISE_FREQUENCY,
      d.y * NOISE_FREQUENCY,
      d.z * NOISE_FREQUENCY,
    );
    const r = o.radius * Math.max(0.2, 1 + o.noise * lump);
    return { x: d.x * r * stretch.x, y: d.y * r * stretch.y, z: d.z * r * stretch.z };
  });
  const minY = Math.min(...points.map((p) => p.y));
  for (const p of points) p.y -= minY;
  const builder = new MeshBuilder({ family: o.family });
  const slot = builder.slot(o.slot);
  if (o.flatShaded === true) {
    for (let t = 0; t < triangles.length; t += 3) {
      const [a, b, c] = [points[triangles[t]], points[triangles[t + 1]], points[triangles[t + 2]]];
      const normal = faceNormal(a, b, c);
      const ia = builder.vertex(a, normal, uvOf(a), slot);
      const ib = builder.vertex(b, normal, uvOf(b), slot);
      const ic = builder.vertex(c, normal, uvOf(c), slot);
      builder.triangle(ia, ib, ic);
    }
    return builder.build();
  }
  const sums = points.map(() => ({ x: 0, y: 0, z: 0 }));
  for (let t = 0; t < triangles.length; t += 3) {
    const [ia, ib, ic] = [triangles[t], triangles[t + 1], triangles[t + 2]];
    const n = cross(points[ia], points[ib], points[ic]);
    for (const index of [ia, ib, ic]) {
      sums[index].x += n.x;
      sums[index].y += n.y;
      sums[index].z += n.z;
    }
  }
  points.forEach((p, i) =>
    builder.vertex(p, normalize(sums[i].x, sums[i].y, sums[i].z), uvOf(p), slot)
  );
  for (let t = 0; t < triangles.length; t += 3) {
    builder.triangle(triangles[t], triangles[t + 1], triangles[t + 2]);
  }
  return builder.build();
}

/** Unit directions and CCW triangles of an icosahedron subdivided `detail` times. */
export function icosphere(detail: number): { directions: Vec3[]; triangles: number[] } {
  const t = (1 + Math.sqrt(5)) / 2;
  const directions: Vec3[] = [
    [-1, t, 0],
    [1, t, 0],
    [-1, -t, 0],
    [1, -t, 0],
    [0, -1, t],
    [0, 1, t],
    [0, -1, -t],
    [0, 1, -t],
    [t, 0, -1],
    [t, 0, 1],
    [-t, 0, -1],
    [-t, 0, 1],
  ].map(([x, y, z]) => normalize(x, y, z));
  // deno-fmt-ignore
  let triangles = [
    0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6,
    7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7,
    9, 8, 1,
  ];
  for (let level = 0; level < detail; level++) {
    const midpoints = new Map<string, number>();
    const midpoint = (a: number, b: number): number => {
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const existing = midpoints.get(key);
      if (existing !== undefined) return existing;
      const [p, q] = [directions[a], directions[b]];
      directions.push(normalize(p.x + q.x, p.y + q.y, p.z + q.z));
      midpoints.set(key, directions.length - 1);
      return directions.length - 1;
    };
    const next: number[] = [];
    for (let i = 0; i < triangles.length; i += 3) {
      const [a, b, c] = [triangles[i], triangles[i + 1], triangles[i + 2]];
      const ab = midpoint(a, b), bc = midpoint(b, c), ca = midpoint(c, a);
      next.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca);
    }
    triangles = next;
  }
  return { directions, triangles };
}

function cross(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
  const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
  return { x: uy * vz - uz * vy, y: uz * vx - ux * vz, z: ux * vy - uy * vx };
}

function faceNormal(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const n = cross(a, b, c);
  return normalize(n.x, n.y, n.z);
}

/** Planar meters: u along x + z, v along y. */
function uvOf(p: Vec3): { x: number; y: number } {
  return { x: p.x + p.z, y: p.y };
}
