/**
 * Placing walls, floors, fences and other Kit Pieces for grammar attachments (internal; M11
 * contract §10.1, §10.2).
 *
 * @module
 */

import { deriveSeed, SeededRandom, type Vec3 } from "@toyart/core";
import { SIDE_EAST, SIDE_WEST } from "../kit/kit_piece_kinds.ts";
import type { MeshSocket } from "../mesh/mesh_data.ts";
import type { GrammarAttachment } from "./evaluate_grammar.ts";
import type { GrammarShape } from "./grammar_rules.ts";
import {
  type BuildingContext,
  FENCE_HEIGHT,
  FLOOR_SLAB_HEIGHT,
  scopeCenter,
} from "./building_context.ts";

/** Vertical faces in a fixed order (seeds depend on it). */
const FACES = ["front", "back", "left", "right"] as const;
type Face = typeof FACES[number];

/** A run of pieces along one face: cell count, cell length, and the placement of cell i. */
interface FaceRun {
  readonly cells: number;
  readonly cellLength: number;
  place(i: number): { position: Vec3; rotationY: number };
}

/**
 * The run of `face` of `scope`, its pieces centered `inset` inside the face. Front and back span
 * the full width; left and right leave `endMargin` free at both ends (the front and back walls).
 */
function faceRun(
  ctx: BuildingContext,
  scope: GrammarShape,
  face: Face,
  inset: number,
  endMargin: number,
): FaceRun {
  const { min, size } = scope;
  const alongX = face === "front" || face === "back";
  const margin = alongX ? 0 : 2 * endMargin;
  const length = Math.max(1e-3, (alongX ? size.x : size.z) - margin);
  const cells = Math.max(1, Math.round(length / ctx.cell));
  const cellLength = length / cells;
  const start = (alongX ? min.x : min.z) + margin / 2;
  const rotationY = { front: 0, back: Math.PI, left: -Math.PI / 2, right: Math.PI / 2 }[face];
  return {
    cells,
    cellLength,
    place(i) {
      const along = start + (i + 0.5) * cellLength;
      const position = face === "front"
        ? { x: along, y: min.y, z: min.z + size.z - inset }
        : face === "back"
        ? { x: along, y: min.y, z: min.z + inset }
        : face === "left"
        ? { x: min.x + inset, y: min.y, z: along }
        : { x: min.x + size.x - inset, y: min.y, z: along };
      return { position, rotationY };
    },
  };
}

/**
 * Walls of one scope: `wall` attachments put walls on their faces with windows by
 * `windowChance`; `door` puts a door in the middle cell of its face; `window` makes every cell of
 * its face a window. Returns the door socket when a door was placed.
 */
export function placeWalls(
  ctx: BuildingContext,
  attachments: readonly GrammarAttachment[],
): MeshSocket[] {
  const scope = attachments[0].scope;
  const kinds = new Map<Face, Set<string>>();
  for (const attachment of attachments) {
    const faces = attachment.at === "faces" ? FACES : FACES.filter((f) => f === attachment.at);
    for (const face of faces) {
      const set = kinds.get(face) ?? new Set<string>();
      set.add(attachment.piece);
      kinds.set(face, set);
    }
  }
  const sockets: MeshSocket[] = [];
  const t = ctx.thickness;
  for (const face of FACES) {
    const requested = kinds.get(face);
    if (requested === undefined) continue;
    const run = faceRun(ctx, scope, face, t / 2, t);
    const random = new SeededRandom(deriveSeed(ctx.seed, "walls", scope.id, face));
    const doorCell = requested.has("door") ? Math.floor((run.cells - 1) / 2) : -1;
    for (let i = 0; i < run.cells; i++) {
      const roll = random.float();
      const opening = i === doorCell
        ? "door"
        : requested.has("window") || roll < ctx.params.windowChance
        ? "window"
        : "none";
      const { position, rotationY } = run.place(i);
      ctx.place({
        piece: "wall",
        sides: SIDE_EAST | SIDE_WEST,
        opening,
        height: Math.max(0.05, scope.size.y),
        mainSlot: ctx.params.wallSlot,
        trimSlot: ctx.params.trimSlot,
        variant: 0,
      }, { position, rotationY, scale: { x: run.cellLength / ctx.cell, y: 1, z: 1 } });
      if (opening === "door" && sockets.length === 0) {
        const normal = rotateY({ x: 0, y: 0, z: 1 }, rotationY);
        sockets.push({
          name: "door",
          position: {
            x: position.x + (normal.x * t) / 2,
            y: position.y,
            z: position.z + (normal.z * t) / 2,
          },
          normal,
        });
      }
    }
  }
  return sockets;
}

/** A floor (or path) slab covering the scope footprint at its bottom. */
export function placeFloor(
  ctx: BuildingContext,
  scope: GrammarShape,
  piece: "floor" | "path",
): void {
  const height = scope.size.y > 0 ? Math.min(scope.size.y, FLOOR_SLAB_HEIGHT) : FLOOR_SLAB_HEIGHT;
  const center = scopeCenter(scope);
  ctx.place({ piece, sides: 0, opening: "none", height, variant: 0 }, {
    position: { x: center.x, y: scope.min.y, z: center.z },
    scale: { x: scope.size.x / ctx.cell, y: 1, z: scope.size.z / ctx.cell },
  });
}

/** Fence runs along the attachment's faces (the full face length, posts on the outline). */
export function placeFences(ctx: BuildingContext, attachment: GrammarAttachment): void {
  const faces = attachment.at === "faces" ? FACES : FACES.filter((f) => f === attachment.at);
  const height = ctx.kit.piece === "fence" ? ctx.kit.height : FENCE_HEIGHT;
  for (const face of faces) {
    const run = faceRun(ctx, attachment.scope, face, ctx.thickness / 4, 0);
    for (let i = 0; i < run.cells; i++) {
      const { position, rotationY } = run.place(i);
      ctx.place({
        piece: "fence",
        sides: SIDE_EAST | SIDE_WEST,
        opening: "none",
        height,
        variant: 0,
      }, {
        position,
        rotationY,
        scale: { x: run.cellLength / ctx.cell, y: 1, z: 1 },
      });
    }
  }
}

/** Any other Kit Piece (ramp, stair, corner): one piece filling the scope footprint. */
export function placeFilling(ctx: BuildingContext, attachment: GrammarAttachment): void {
  const scope = attachment.scope;
  const center = scopeCenter(scope);
  ctx.place({
    piece: attachment.piece as "ramp",
    opening: "none",
    height: scope.size.y > 0 ? scope.size.y : ctx.kit.height,
    variant: 0,
  }, {
    position: { x: center.x, y: scope.min.y, z: center.z },
    scale: { x: scope.size.x / ctx.cell, y: 1, z: scope.size.z / ctx.cell },
  });
}

function rotateY(v: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle), s = Math.sin(angle);
  const x = c * v.x + s * v.z, z = -s * v.x + c * v.z;
  return { x: Math.abs(x) < 1e-12 ? 0 : x, y: v.y, z: Math.abs(z) < 1e-12 ? 0 : z };
}
