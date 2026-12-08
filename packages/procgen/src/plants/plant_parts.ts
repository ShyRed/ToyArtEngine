/**
 * Plant part builders (internal; M11 contract §8): trunks, branches, canopies, flower heads and
 * grass blades. Each returns parts in `wood` (trunks, branches) or `felt` (everything else).
 *
 * @module
 */

import { deriveSeed, type Seed, type SeededRandom } from "@toyart/core";
import { normalize } from "../mesh/affine.ts";
import { MeshBuilder } from "../mesh/mesh_builder.ts";
import type { MeshData } from "../mesh/mesh_data.ts";
import { transformMesh } from "../mesh/mesh_ops.ts";
import { bevelledCylinder } from "../mesh/primitives/bevelled_cylinder.ts";
import { blob } from "../mesh/primitives/blob.ts";
import { scallopRim } from "../nature/scallop.ts";

/** Every `plant@2` form; the first four are `plant@1`'s. */
export const PLANT_FORMS = [
  "tree",
  "bush",
  "flower",
  "tuft",
  "layeredTree",
  "fanPalm",
  "fern",
] as const;

/** One `plant@2` form. */
export type PlantForm = typeof PLANT_FORMS[number];

/** Resolved `plant@2` params. */
export interface PlantParams {
  readonly form: PlantForm;
  readonly height: number;
  readonly trunkRadius: number;
  readonly branchLevels: number;
  readonly branchAngle: number;
  readonly canopyShape: "round" | "cone" | "puff";
  readonly canopyCount: number;
  readonly canopyRadius: number;
  readonly canopyNoise: number;
  readonly trunkSlot: string;
  readonly canopySlot: string;
  readonly accentSlot: string;
  /** Rim lobes of leaf clumps (`layeredTree`, `bush`); 0 = smooth (the `plant@1` bush). */
  readonly scallops: number;
  /** Flowers of a `flower` cluster; 1 = the single `plant@1` flower. */
  readonly clusterCount: number;
  /** Mesh level of detail from `input.lod` (M13 §10.2); absent = 0. */
  readonly lod?: 0 | 1 | 2;
}

/**
 * Segments of a round part at a mesh level of detail: all at lod 0, 60 % at lod 1, half at lod 2,
 * never fewer than `min`.
 */
export function lodSegments(segments: number, lod: 0 | 1 | 2 = 0, min = 4): number {
  if (lod === 0) return segments;
  return Math.max(min, Math.round(segments * (lod === 1 ? 0.6 : 0.5)));
}

/** Blob subdivisions at a mesh level of detail: one fewer per level, never below 1. */
export function lodDetail(detail: 1 | 2 | 3, lod: 0 | 1 | 2 = 0): 1 | 2 | 3 {
  return Math.max(1, detail - lod) as 1 | 2 | 3;
}

/** Families of plant parts. */
export const PLANT_FAMILIES = { trunk: "wood", leaves: "felt" } as const;

/** Sets sway per vertex from height: `from` at y = y0 rising linearly to `to` at y = y1. */
export function withSway(
  mesh: MeshData,
  y0: number,
  y1: number,
  from: number,
  to: number,
): MeshData {
  const sway = new Float32Array(mesh.sway.length);
  const span = Math.max(1e-6, y1 - y0);
  for (let v = 0; v < sway.length; v++) {
    const t = Math.min(1, Math.max(0, (mesh.positions[v * 3 + 1] - y0) / span));
    sway[v] = from + (to - from) * t;
  }
  return { ...mesh, sway };
}

/** A tapered trunk from the ground to `height`. */
export function trunk(p: PlantParams, radius: number, height: number): MeshData {
  const mesh = bevelledCylinder({
    slot: p.trunkSlot,
    family: PLANT_FAMILIES.trunk,
    radius,
    height,
    taper: 0.7,
    radialSegments: lodSegments(10, p.lod),
    bevelSegments: p.lod ? 1 : 2,
  });
  return withSway(mesh, 0, height, 0, 0.15);
}

/** A branch leaving the trunk at (0, y, 0) with the given yaw, tilted `angle` degrees. */
export function branch(
  p: PlantParams,
  radius: number,
  length: number,
  y: number,
  yaw: number,
): MeshData {
  const tilt = (p.branchAngle * Math.PI) / 180;
  const stick = bevelledCylinder({
    slot: p.trunkSlot,
    family: PLANT_FAMILIES.trunk,
    radius,
    height: length,
    taper: 0.6,
    radialSegments: lodSegments(8, p.lod),
    bevelSegments: 1,
  });
  const swayed = withSway(stick, 0, length, 0.15, 0.3);
  const q = { x: Math.sin(tilt / 2), y: 0, z: 0, w: Math.cos(tilt / 2) };
  return transformMesh(swayed, { rotation: q, rotationY: yaw, position: { x: 0, y, z: 0 } });
}

/** The tip of a branch made by {@link branch}. */
export function branchTip(
  p: PlantParams,
  length: number,
  y: number,
  yaw: number,
): { x: number; y: number; z: number } {
  const tilt = (p.branchAngle * Math.PI) / 180;
  const out = Math.sin(tilt) * length;
  // Tilt about +X leans +Y towards +Z; the yaw then turns that direction about +Y.
  return { x: out * Math.sin(yaw), y: y + Math.cos(tilt) * length, z: out * Math.cos(yaw) };
}

/** A canopy blob centered at `center` with radius `radius`. */
export function canopyBlob(
  p: PlantParams,
  seed: Seed,
  center: { x: number; y: number; z: number },
  radius: number,
  slot: string,
  detail: 1 | 2 | 3,
  squash = 0.9,
  scallops = 0,
): MeshData {
  const round = blob({
    slot,
    family: PLANT_FAMILIES.leaves,
    radius,
    noise: p.canopyNoise,
    seed,
    detail: lodDetail(detail, p.lod),
    stretch: { x: 1, y: squash, z: 1 },
  });
  const half = radius * squash;
  const mesh = scallops > 0
    ? scallopRim(round, { count: scallops, depth: 0.14, rimY: half * 0.85, band: half * 0.45 })
    : round;
  return transformMesh(mesh, {
    position: { x: center.x, y: center.y - radius * squash, z: center.z },
  });
}

/** A cone canopy layer (a nearly closed bevelled cone) from `base` up by `height`. */
export function coneLayer(
  radius: number,
  base: number,
  height: number,
  slot: string,
  lod: 0 | 1 | 2 = 0,
): MeshData {
  const cone = bevelledCylinder({
    slot,
    family: PLANT_FAMILIES.leaves,
    radius,
    height,
    taper: 0.08,
    bevel: Math.min(radius * 0.25, height * 0.2),
    radialSegments: lodSegments(20, lod, 6),
    bevelSegments: lod === 0 ? 3 : 1,
  });
  return transformMesh(cone, { position: { x: 0, y: base, z: 0 } });
}

/** One folded grass blade (front and back faces), leaning outwards. */
export function blade(
  builder: MeshBuilder,
  slot: number,
  random: SeededRandom,
  height: number,
  width: number,
  at: { x: number; z: number },
): void {
  const yaw = random.range(0, Math.PI * 2);
  const lean = random.range(0.15, 0.45) * height;
  const h = height * random.range(0.7, 1);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const local = (x: number, y: number, z: number) => ({
    x: at.x + c * x + s * z,
    y,
    z: at.z - s * x + c * z,
  });
  const left = local(-width / 2, 0, 0);
  const fold = local(0, 0, -width * 0.25);
  const right = local(width / 2, 0, 0);
  const tip = local(0, h, lean);
  const faces: [typeof left, typeof left, typeof left][] = [[left, fold, tip], [fold, right, tip]];
  for (const [a, b, d] of faces) {
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
    const vx = d.x - a.x, vy = d.y - a.y, vz = d.z - a.z;
    const front = normalize(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    const back = { x: -front.x, y: -front.y, z: -front.z };
    const sway = (y: number) => y / h;
    const uv = (point: typeof a) => ({ x: point.x + point.z, y: point.y });
    const i = builder.vertex(a, front, uv(a), slot, 1, sway(a.y));
    builder.vertex(b, front, uv(b), slot, 1, sway(b.y));
    builder.vertex(d, front, uv(d), slot, 1, sway(d.y));
    builder.triangle(i, i + 1, i + 2);
    const j = builder.vertex(a, back, uv(a), slot, 1, sway(a.y));
    builder.vertex(b, back, uv(b), slot, 1, sway(b.y));
    builder.vertex(d, back, uv(d), slot, 1, sway(d.y));
    builder.triangle(j, j + 2, j + 1);
  }
}

/** A child seed of a plant seed. */
export function partSeed(seed: Seed, part: string, index: number): Seed {
  return deriveSeed(seed, part, index);
}
