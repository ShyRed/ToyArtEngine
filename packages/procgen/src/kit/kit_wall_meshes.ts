/**
 * Line Kit Piece meshes (internal; M11 contract §9.1, §9.2): walls, corners, walls with an
 * opening, and fences. A set side bit is a connection: an arm from the cell center to that edge.
 *
 * @module
 */

import type { SeededRandom } from "@toyart/core";
import type { MeshData } from "../mesh/mesh_data.ts";
import { unionConvex } from "../mesh/mesh_ops.ts";
import { SIDE_EAST, SIDE_NORTH, SIDE_SOUTH, SIDE_WEST } from "./kit_piece_kinds.ts";
import { kitSlab } from "./kit_slab.ts";
import type { KitPieceParams } from "./kit_piece_params.ts";

/** Bevel subdivisions of single-slab pieces and of the parts of multi-part pieces. */
export const KIT_SEGMENTS = { single: 3, part: 2 } as const;

/** Door and window proportions relative to the cell and the wall height (TUNED). */
export const OPENING_SIZES = {
  door: { width: 0.55, bottom: 0, top: 0.78 },
  window: { width: 0.5, bottom: 0.38, top: 0.76 },
} as const;

/** Arms of a sides mask, as (side bit, direction x, direction z). */
const ARMS = [
  [SIDE_NORTH, 0, -1],
  [SIDE_EAST, 1, 0],
  [SIDE_SOUTH, 0, 1],
  [SIDE_WEST, -1, 0],
] as const;

/** A wall (or corner) of `sides` connections; straight walls are one slab. */
export function wallMesh(p: KitPieceParams, sides: number, random: SeededRandom): MeshData[] {
  const c = p.cellSize / 2;
  const t = Math.min(p.thickness, p.cellSize) / 2;
  const slab = (min: [number, number], max: [number, number], flush: object, segments: number) =>
    kitSlab({
      min: { x: min[0], y: 0, z: min[1] },
      max: { x: max[0], y: p.height, z: max[1] },
      radius: p.bevel,
      segments,
      slot: p.mainSlot,
      family: p.family,
      flush,
    });
  if (sides === (SIDE_EAST | SIDE_WEST)) {
    return [slab([-c, -t], [c, t], { xMin: true, xMax: true }, KIT_SEGMENTS.part)];
  }
  if (sides === (SIDE_NORTH | SIDE_SOUTH)) {
    return [slab([-t, -c], [t, c], { zMin: true, zMax: true }, KIT_SEGMENTS.part)];
  }
  if (sides === 0) {
    const pillar = t * 1.6;
    const height = p.height * (1 + (p.variant === 0 ? 0 : random.range(-0.03, 0.03)));
    return [kitSlab({
      min: { x: -pillar, y: 0, z: -pillar },
      max: { x: pillar, y: height, z: pillar },
      radius: p.bevel,
      segments: KIT_SEGMENTS.single,
      slot: p.mainSlot,
      family: p.family,
    })];
  }
  const parts = [slab([-t, -t], [t, t], {}, KIT_SEGMENTS.part)];
  for (const [bit, dx, dz] of ARMS) {
    if ((sides & bit) === 0) continue;
    const min: [number, number] = [dx < 0 ? -c : dx > 0 ? 0 : -t, dz < 0 ? -c : dz > 0 ? 0 : -t];
    const max: [number, number] = [dx > 0 ? c : dx < 0 ? 0 : t, dz > 0 ? c : dz < 0 ? 0 : t];
    const flush = { xMin: dx < 0, xMax: dx > 0, zMin: dz < 0, zMax: dz > 0 };
    parts.push(slab(min, max, flush, KIT_SEGMENTS.part));
  }
  return [unionConvex(parts)];
}

/** A straight east-west wall with a door or window opening framed in the trim slot. */
export function openingWallMesh(p: KitPieceParams, opening: "door" | "window"): MeshData[] {
  const c = p.cellSize / 2;
  const t = Math.min(p.thickness, p.cellSize) / 2;
  const size = OPENING_SIZES[opening];
  const w = (size.width * p.cellSize) / 2;
  const bottom = size.bottom * p.height;
  const top = size.top * p.height;
  const frame = Math.min(0.06, w / 3);
  const box = (
    x: [number, number],
    y: [number, number],
    z: [number, number],
    slot: string,
    flushX = false,
  ) =>
    kitSlab({
      min: { x: x[0], y: y[0], z: z[0] },
      max: { x: x[1], y: y[1], z: z[1] },
      radius: Math.min(p.bevel, frame / 2),
      segments: KIT_SEGMENTS.part,
      slot,
      family: p.family,
      flush: flushX ? { xMin: true, xMax: true } : {},
    });
  const wall = (x: [number, number], y: [number, number]) =>
    kitSlab({
      min: { x: x[0], y: y[0], z: -t },
      max: { x: x[1], y: y[1], z: t },
      radius: p.bevel,
      segments: KIT_SEGMENTS.part,
      slot: p.mainSlot,
      family: p.family,
      flush: { xMin: true, xMax: true },
    });
  const depth: [number, number] = [-t * 1.15, t * 1.15];
  const parts = [
    wall([-c, -w], [0, p.height]),
    wall([w, c], [0, p.height]),
    wall([-w, w], [top, p.height]),
    box([-w - frame, w + frame], [top, top + frame], depth, p.trimSlot),
  ];
  if (opening === "window") {
    parts.push(wall([-w, w], [0, bottom]));
    parts.push(box([-w - frame, w + frame], [bottom - frame, bottom], depth, p.trimSlot));
  } else {
    parts.push(box([-w, w], [0, top], [-t * 0.3, t * 0.3], p.trimSlot, true));
  }
  return parts;
}

/** A fence: a post at the center, two rails per connection, pickets on straight runs. */
export function fenceMesh(p: KitPieceParams, sides: number, random: SeededRandom): MeshData[] {
  const c = p.cellSize / 2;
  const post = Math.min(p.thickness, p.cellSize / 2) / 2;
  const jitter = () => (p.variant === 0 ? 1 : 1 + random.range(-0.05, 0.05));
  const piece = (
    min: [number, number, number],
    max: [number, number, number],
    slot: string,
    flush = {},
  ) =>
    kitSlab({
      min: { x: min[0], y: min[1], z: min[2] },
      max: { x: max[0], y: max[1], z: max[2] },
      radius: Math.min(p.bevel, (max[0] - min[0]) / 2, (max[2] - min[2]) / 2),
      segments: KIT_SEGMENTS.part,
      slot,
      family: p.family,
      flush,
    });
  const parts = [piece([-post, 0, -post], [post, p.height * jitter(), post], p.trimSlot)];
  const rail = Math.max(0.02, post * 0.35);
  const railHeight = Math.max(0.03, p.height * 0.09);
  const arms = ARMS.filter(([bit]) => (sides & bit) !== 0);
  const straight = sides === (SIDE_EAST | SIDE_WEST) || sides === (SIDE_NORTH | SIDE_SOUTH);
  for (const [, dx, dz] of arms) {
    // A straight run gets rails across the whole cell, built once with the east or south arm.
    const skipRails = straight && (dx < 0 || dz < 0);
    for (const level of skipRails ? [] : [0.35, 0.75]) {
      const y = p.height * level;
      const across = straight ? -c : 0;
      const x0 = dx < 0 ? -c : dx > 0 ? across : -rail, x1 = dx > 0 ? c : dx < 0 ? 0 : rail;
      const z0 = dz < 0 ? -c : dz > 0 ? across : -rail, z1 = dz > 0 ? c : dz < 0 ? 0 : rail;
      const flush = {
        xMin: dx < 0 || (straight && dx > 0),
        xMax: dx > 0,
        zMin: dz < 0 || (straight && dz > 0),
        zMax: dz > 0,
      };
      parts.push(piece([x0, y, z0], [x1, y + railHeight, z1], p.mainSlot, flush));
    }
    if (arms.length > 2) continue;
    const half = post * 0.8;
    const along = c / 2;
    const cx = dx * along, cz = dz * along;
    const top = p.height * 0.88 * jitter();
    const thin = rail * 0.6;
    const [hx, hz] = dx !== 0 ? [half, thin] : [thin, half];
    parts.push(piece([cx - hx, 0, cz - hz], [cx + hx, top, cz + hz], p.mainSlot));
  }
  return parts;
}
