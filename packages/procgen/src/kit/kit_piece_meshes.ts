/**
 * Kit Piece meshes (PROC-06; M11 contract §9.1, §9.2): one part per piece in the Kit Set's
 * family, pivot bottom center of the cell, fitting `cellSize` exactly.
 *
 * @module
 */

import { deriveSeed, type Seed, SeededRandom, type Vec2 } from "@toyart/core";
import type { MeshData } from "../mesh/mesh_data.ts";
import { boundsOf, mergeMeshes, transformMesh } from "../mesh/mesh_ops.ts";
import { extrusion } from "../mesh/primitives/extrusion.ts";
import { roundedBox } from "../mesh/primitives/rounded_box.ts";
import { applyToyShading } from "../mesh/shading.ts";
import { SIDE_EAST, SIDE_NORTH, SIDE_SOUTH, SIDE_WEST } from "./kit_piece_kinds.ts";
import type { KitPieceParams } from "./kit_piece_params.ts";
import { kitLedgeParts } from "./kit_ledge_meshes.ts";
import { kitSlab } from "./kit_slab.ts";
import { fenceMesh, KIT_SEGMENTS, openingWallMesh, wallMesh } from "./kit_wall_meshes.ts";

/** Rotation taking the extrusion axis (+Y) to +X, outline x to +Z and outline y to +Y. */
export const EXTRUDE_TO_SIDE = { x: -0.5, y: -0.5, z: -0.5, w: 0.5 } as const;

/** The single merged, shaded part of one Kit Piece. */
export function kitPieceMesh(p: KitPieceParams, seed: Seed): MeshData {
  const random = new SeededRandom(deriveSeed(seed, "variant", p.variant));
  const parts = pieceParts(p, random);
  const merged = parts.length === 1 ? parts[0] : mergeMeshes(parts);
  return applyToyShading(merged);
}

function pieceParts(p: KitPieceParams, random: SeededRandom): MeshData[] {
  switch (p.piece) {
    case "floor":
      return [floorSlab(p, p.mainSlot, p.height)];
    case "path":
      return pathParts(p, random);
    case "wall":
      return p.opening === "none" ? wallMesh(p, p.sides, random) : openingWallMesh(p, p.opening);
    case "corner":
      return wallMesh(p, cornerSides(p.sides), random);
    case "fence":
      return fenceMesh(p, p.sides, random);
    case "ramp":
      return [rampMesh(p)];
    case "stair":
      return stairParts(p);
    case "roof":
      return [roofMesh(p)];
    case "scallopedLedge":
    case "roundedStoneLedge":
      // One part in the piece's family: the felt lips are left out (kitPiece@2 keeps them).
      return kitLedgeParts(p, random).filter((part) => part.family === p.family);
  }
}

/** Two adjacent arms: the given mask when it is one, else north and east. */
function cornerSides(sides: number): number {
  const adjacent = [
    SIDE_NORTH | SIDE_EAST,
    SIDE_EAST | SIDE_SOUTH,
    SIDE_SOUTH | SIDE_WEST,
    SIDE_WEST | SIDE_NORTH,
  ];
  return adjacent.includes(sides) ? sides : SIDE_NORTH | SIDE_EAST;
}

/** A floor slab: edges with a neighbour (set bits) are flush, the others rounded. */
function floorSlab(p: KitPieceParams, slot: string, height: number): MeshData {
  const c = p.cellSize / 2;
  return kitSlab({
    min: { x: -c, y: 0, z: -c },
    max: { x: c, y: height, z: c },
    radius: p.bevel,
    segments: KIT_SEGMENTS.single,
    slot,
    family: p.family,
    flush: {
      zMin: (p.sides & SIDE_NORTH) !== 0,
      xMax: (p.sides & SIDE_EAST) !== 0,
      zMax: (p.sides & SIDE_SOUTH) !== 0,
      xMin: (p.sides & SIDE_WEST) !== 0,
    },
  });
}

/** A low bed in the trim slot with four rounded stepping stones in the main slot on top. */
function pathParts(p: KitPieceParams, random: SeededRandom): MeshData[] {
  const bed = p.height * 0.5;
  const parts = [floorSlab(p, p.trimSlot, bed)];
  const quarter = p.cellSize / 4;
  for (const [qx, qz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const radius = quarter * 0.78 * (1 + random.range(-0.08, 0.08));
    const outline: Vec2[] = [];
    for (let i = 0; i < 7; i++) {
      const angle = (i / 7) * Math.PI * 2 + random.range(-0.15, 0.15);
      const r = radius * (1 + random.range(-0.12, 0.12));
      outline.push({ x: Math.cos(angle) * r, y: Math.sin(angle) * r });
    }
    const stone = extrusion({
      slot: p.mainSlot,
      family: p.family,
      outline,
      height: p.height * 0.6,
      bevel: Math.min(p.bevel, p.height * 0.25),
      segments: 2,
    });
    const jitter = quarter * 0.12;
    parts.push(transformMesh(stone, {
      position: {
        x: qx * quarter + random.range(-jitter, jitter),
        y: bed * 0.75,
        z: qz * quarter + random.range(-jitter, jitter),
      },
    }));
  }
  return parts;
}

/** A wedge rising from the south edge (y = 0) to the north edge (y = height). */
function rampMesh(p: KitPieceParams): MeshData {
  const c = p.cellSize / 2;
  const wedge = extrusion({
    slot: p.mainSlot,
    family: p.family,
    outline: [{ x: c, y: 0 }, { x: -c, y: 0 }, { x: -c, y: p.height }],
    height: p.cellSize,
    bevel: Math.min(p.bevel, p.height / 4),
    segments: KIT_SEGMENTS.part,
  });
  return transformMesh(wedge, { rotation: EXTRUDE_TO_SIDE, position: { x: -c, y: 0, z: 0 } });
}

/** Steps of about 0.2 m (2..6) climbing towards the north edge. */
function stairParts(p: KitPieceParams): MeshData[] {
  const c = p.cellSize / 2;
  const steps = Math.max(2, Math.min(6, Math.round(p.height / 0.2)));
  const depth = p.cellSize / steps;
  return Array.from({ length: steps }, (_, i) =>
    kitSlab({
      min: { x: -c, y: 0, z: c - (i + 1) * depth },
      max: { x: c, y: (p.height * (i + 1)) / steps, z: c - i * depth },
      radius: p.bevel,
      segments: KIT_SEGMENTS.part,
      slot: p.mainSlot,
      family: p.family,
      flush: { xMin: true, xMax: true },
    }));
}

/**
 * A roof slab rising from the south edge (y = 0) towards the north edge: pitch atan(height /
 * cellSize), shortened so the tilted slab stays inside the cell.
 */
function roofMesh(p: KitPieceParams): MeshData {
  const pitch = Math.atan2(p.height, p.cellSize);
  const thickness = Math.max(0.04, Math.min(p.thickness * 0.5, p.height / 2));
  const sin = Math.sin(pitch), cos = Math.cos(pitch);
  const slope = Math.max(0.05, (p.cellSize - thickness * sin) / cos);
  const slab = roundedBox({
    slot: p.mainSlot,
    family: p.family,
    size: { x: p.cellSize, y: thickness, z: slope },
    radius: Math.min(p.bevel, thickness / 2),
    segments: KIT_SEGMENTS.single,
  });
  const tilted = transformMesh(slab, {
    rotation: { x: Math.sin(pitch / 2), y: 0, z: 0, w: Math.cos(pitch / 2) },
    position: { x: 0, y: 0, z: (-thickness * sin) / 2 },
  });
  // The rounded lower corner sits above the sharp one: rest the lowest vertex on y = 0.
  return transformMesh(tilted, { position: { x: 0, y: -boundsOf([tilted]).min.y, z: 0 } });
}
