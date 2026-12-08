/**
 * Ledge Kit Pieces of `kitPiece@2` (PROC-36; M21 contract §14.1): `scallopedLedge` (a raised slab
 * whose open edges are faced with half-round scallops) and `roundedStoneLedge` (open edges faced
 * with rounded stone lumps). Both roll a grass lip in `trimSlot` along every open top edge. Area
 * tiling: a set side bit is a neighbour, so that edge is flush and gets no face and no lip.
 *
 * @module
 */

import type { SeededRandom, Vec2 } from "@toyart/core";
import type { MeshData } from "../mesh/mesh_data.ts";
import { transformMesh } from "../mesh/mesh_ops.ts";
import { bevelledCylinder } from "../mesh/primitives/bevelled_cylinder.ts";
import { blob } from "../mesh/primitives/blob.ts";
import { lathe } from "../mesh/primitives/lathe.ts";
import { SIDE_EAST, SIDE_NORTH, SIDE_SOUTH, SIDE_WEST } from "./kit_piece_kinds.ts";
import type { KitPieceParams } from "./kit_piece_params.ts";
import { kitSlab } from "./kit_slab.ts";
import { KIT_SEGMENTS } from "./kit_wall_meshes.ts";

/** The ledge kinds `kitPiece@2` adds. */
export const KIT_LEDGE_KINDS = ["scallopedLedge", "roundedStoneLedge"] as const;

/** Material Family of the rolled lips. */
export const LEDGE_LIP_FAMILY = "felt";

/** Rotation taking +Y to +X (a capsule lying along +X). */
const LIE_ALONG_X = { x: 0, y: 0, z: -Math.SQRT1_2, w: Math.SQRT1_2 } as const;

/** One cell edge: its side bit, its outward direction and whether it runs along x. */
interface LedgeEdge {
  readonly bit: number;
  readonly out: Vec2;
  readonly alongX: boolean;
}

const EDGES: readonly LedgeEdge[] = [
  { bit: SIDE_NORTH, out: { x: 0, y: -1 }, alongX: true },
  { bit: SIDE_EAST, out: { x: 1, y: 0 }, alongX: false },
  { bit: SIDE_SOUTH, out: { x: 0, y: 1 }, alongX: true },
  { bit: SIDE_WEST, out: { x: -1, y: 0 }, alongX: false },
];

/** Every part of a ledge piece: the slab and faces in `family`, the lips in felt. */
export function kitLedgeParts(p: KitPieceParams, random: SeededRandom): MeshData[] {
  const c = p.cellSize / 2;
  const scalloped = p.piece === "scallopedLedge";
  // Scallops: 2–3 per edge by cell size; lumps (80 triangles each) always 2, within 1 200.
  const count = scalloped ? Math.max(2, Math.min(3, Math.round(p.cellSize / 0.4))) : 2;
  const radius = scalloped ? p.cellSize / (2 * count) : (p.cellSize / (2 * count)) * 0.8;
  // Face elements sit with their centres on the slab's open faces, inside the cell.
  const inset = scalloped ? radius : radius * 1.2;
  const open = (bit: number) => (p.sides & bit) === 0;
  const parts: MeshData[] = [kitSlab({
    min: { x: open(SIDE_WEST) ? -c + inset : -c, y: 0, z: open(SIDE_NORTH) ? -c + inset : -c },
    max: { x: open(SIDE_EAST) ? c - inset : c, y: p.height, z: open(SIDE_SOUTH) ? c - inset : c },
    radius: p.bevel,
    segments: KIT_SEGMENTS.part,
    slot: p.mainSlot,
    family: p.family,
    flush: {
      zMin: !open(SIDE_NORTH),
      xMax: !open(SIDE_EAST),
      zMax: !open(SIDE_SOUTH),
      xMin: !open(SIDE_WEST),
    },
  })];
  for (const edge of EDGES) {
    if (!open(edge.bit)) continue;
    for (let i = 0; i < count; i++) {
      const along = -c + (p.cellSize * (i + 0.5)) / count;
      const at = onEdge(p, edge, along, inset);
      parts.push(scalloped ? scallop(p, at, radius) : stoneLump(p, at, radius, random));
    }
    // The lip stops where an open neighbouring edge's face begins, so lips meet at corners.
    const [lowBit, highBit] = edge.alongX ? [SIDE_WEST, SIDE_EAST] : [SIDE_NORTH, SIDE_SOUTH];
    const low = -c + (open(lowBit) ? inset : 0);
    const high = c - (open(highBit) ? inset : 0);
    parts.push(lip(p, edge, inset, low, high));
  }
  return parts;
}

/** A point `inset` inside the edge, `along` metres along it. */
function onEdge(p: KitPieceParams, edge: LedgeEdge, along: number, inset: number): Vec2 {
  const c = p.cellSize / 2 - inset;
  return edge.alongX ? { x: along, y: edge.out.y * c } : { x: edge.out.x * c, y: along };
}

/** A half-round scallop standing at `at` on the slab's open face. */
function scallop(p: KitPieceParams, at: Vec2, radius: number): MeshData {
  const column = bevelledCylinder({
    slot: p.mainSlot,
    family: p.family,
    radius,
    height: p.height * 0.94,
    bevel: Math.min(radius * 0.4, p.height * 0.2),
    radialSegments: 6,
    bevelSegments: 1,
  });
  return transformMesh(column, { position: { x: at.x, y: 0, z: at.y } });
}

/** A rounded stone lump half-buried at `at` in the slab's open face. */
function stoneLump(p: KitPieceParams, at: Vec2, radius: number, random: SeededRandom): MeshData {
  const lump = blob({
    slot: p.mainSlot,
    family: p.family,
    radius: radius * random.range(0.9, 1),
    noise: 0.12,
    seed: Math.floor(random.range(0, 4294967295)),
    detail: 1,
    stretch: { x: 1, y: Math.max(0.3, Math.min(1.6, (p.height * 0.9) / (2 * radius))), z: 1 },
  });
  return transformMesh(lump, { position: { x: at.x, y: p.height * 0.03, z: at.y } });
}

/**
 * A rolled grass lip along the edge's top from `low` to `high` (metres along the edge), over the
 * slab's open face `inset` inside the cell.
 */
function lip(
  p: KitPieceParams,
  edge: LedgeEdge,
  inset: number,
  low: number,
  high: number,
): MeshData {
  const radius = Math.max(0.02, Math.min(0.1, p.height * 0.25, p.cellSize * 0.08));
  const length = Math.max(2 * radius, high - low);
  const capsule = lathe({
    slot: p.trimSlot,
    family: LEDGE_LIP_FAMILY,
    profile: capsuleProfile(radius, length),
    segments: 6,
  });
  const centred = transformMesh(capsule, {
    rotation: LIE_ALONG_X,
    position: { x: -length / 2, y: 0, z: 0 },
  });
  const at = onEdge(p, edge, (low + high) / 2, Math.max(inset, radius));
  return transformMesh(centred, {
    rotationY: edge.alongX ? 0 : Math.PI / 2,
    position: { x: at.x, y: p.height - radius * 0.3, z: at.y },
  });
}

/** A capsule profile of `radius` and total `length` with two arc steps per end. */
function capsuleProfile(radius: number, length: number): Vec2[] {
  const body = Math.max(0, length - 2 * radius);
  const s = Math.SQRT1_2;
  return [
    { x: 0, y: 0 },
    { x: radius * s, y: radius * (1 - s) },
    { x: radius, y: radius },
    { x: radius, y: radius + body },
    { x: radius * s, y: radius + body + radius * s },
    { x: 0, y: length },
  ];
}
