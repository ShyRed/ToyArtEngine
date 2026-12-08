/**
 * Generator `kitPiece@2` (PROC-06; M11 contract §9; version 2 adds Mesh Detail, M21 §10): every Kit
 * Piece kind from one Generator. Kit Sets are its Generator Presets.
 *
 * @module
 */

import { defineGenerator } from "../generator.ts";
import type { GeneratedMesh } from "../mesh/mesh_data.ts";
import { finishMesh } from "../mesh/finish_mesh.ts";
import { kitPieceMesh } from "./kit_piece_meshes.ts";
import { KIT_PIECE_PARAMS, type KitPieceParams } from "./kit_piece_params.ts";
import { kitSockets } from "./kit_sockets.ts";

/**
 * `kitPiece@2`: one Kit Piece, pivot bottom center of the cell, fitting `cellSize` exactly, one
 * part in `family`, sway 0, sockets north/east/south/west/top/bottom (+ opening).
 *
 * Params (default, range):
 * - `piece` enum floor/wall/corner/ramp/stair/roof/fence/path (floor).
 * - `tiling` enum area/line/none (area): read by the auto-tiler, not by the mesh.
 * - `sides` 0..15 (0): area pieces (floor, path): set bit = neighbour present, that edge is flush;
 *   line pieces (wall, fence): set bit = an arm to that edge. corner uses two adjacent arms.
 *   ramp, stair and roof ignore it.
 * - `opening` enum none/door/window (none): walls only; a straight east-west wall with a framed
 *   opening in `trimSlot`.
 * - `cellSize` m 0.5..4 (1); `height` m 0.05..4 (0.2); `thickness` m 0.05..1 (0.25);
 *   `bevel` m 0..0.2 (0.05); `variant` 0..3 (0): small seeded shape variation (stones, pickets,
 *   pillars); 0 is the plain shape.
 * - `mainSlot` (pebble-blue-gray), `trimSlot` (wood), `family` (clay).
 *
 * Triangles: at most 1 200 per piece (Kit block budget); a ramp is a bevelled wedge of ~40.
 */
export const kitPiece = defineGenerator({
  name: "kitPiece",
  version: 2,
  doc: "One Kit Piece (floor, wall, corner, ramp, stair, roof, fence, path) of a Kit Set.",
  output: "mesh",
  params: KIT_PIECE_PARAMS,
  run(seed, params): GeneratedMesh {
    const p = params as KitPieceParams;
    const part = kitPieceMesh(p, seed);
    return finishMesh([part], kitSockets(p), { seed });
  },
});
