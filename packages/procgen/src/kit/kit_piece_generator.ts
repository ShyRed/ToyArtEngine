/**
 * Generator `kitPiece@2` (PROC-06, PROC-36; M11 contract §9, M21 contract §10 and §14.1): every
 * Kit Piece kind from one Generator. Kit Sets are its Generator Presets. Version 2 adds Mesh
 * Detail (M21 §10) and the ledge kinds (M21 §14.1).
 *
 * - Implementation note (N): the Generator registry holds one version per name, so `kitPiece@2`
 *   is a superset of `kitPiece@1`: the `kitPiece@1` kinds keep their shapes (now with Mesh
 *   Detail), and Recipes move to `generatorVersion: 2`.
 *
 * @module
 */

import { deriveSeed, SeededRandom } from "@toyart/core";
import { defineGenerator } from "../generator.ts";
import type { GeneratedMesh } from "../mesh/mesh_data.ts";
import { finishMesh } from "../mesh/finish_mesh.ts";
import { natureBakeOf, natureMesh } from "../nature/nature_mesh.ts";
import { KIT_LEDGE_KINDS, kitLedgeParts } from "./kit_ledge_meshes.ts";
import { kitPieceMesh } from "./kit_piece_meshes.ts";
import { KIT_PIECE_PARAMS, type KitPieceParams } from "./kit_piece_params.ts";
import { kitSockets } from "./kit_sockets.ts";

/**
 * `kitPiece@2`: one Kit Piece, pivot bottom center of the cell, fitting `cellSize` exactly, one
 * part in `family` (ledges add a `felt` part for their lips), sway 0, sockets
 * north/east/south/west/top/bottom (+ opening).
 *
 * Params (default, range):
 * - `piece` enum floor/wall/corner/ramp/stair/roof/fence/path/scallopedLedge/roundedStoneLedge
 *   (floor).
 * - `tiling` enum area/line/none (area): read by the auto-tiler, not by the mesh.
 * - `sides` 0..15 (0): area pieces (floor, path, ledges): set bit = neighbour present, that edge
 *   is flush (a ledge gets no face and no lip there); line pieces (wall, fence): set bit = an arm
 *   to that edge. corner uses two adjacent arms. ramp, stair and roof ignore it.
 * - `opening` enum none/door/window (none): walls only; a straight east-west wall with a framed
 *   opening in `trimSlot`.
 * - `cellSize` m 0.5..4 (1); `height` m 0.05..4 (0.2); `thickness` m 0.05..1 (0.25);
 *   `bevel` m 0..0.2 (0.05); `variant` 0..3 (0): small seeded shape variation (stones, pickets,
 *   pillars); 0 is the plain shape.
 * - `mainSlot` (pebble-blue-gray), `trimSlot` (wood; a ledge's rolled grass lip), `family` (clay).
 *
 * Ledges name their bakes (`lumps` for a clay body, `paintedStrokes` for the lips).
 * Triangles: at most 1 200 per piece (Kit block budget); a ramp is a bevelled wedge of ~40.
 */
export const kitPiece = defineGenerator({
  name: "kitPiece",
  version: 2,
  doc:
    "One Kit Piece (floor, wall, corner, ramp, stair, roof, fence, path, scalloped or rounded-stone ledge) of a Kit Set.",
  output: "mesh",
  params: KIT_PIECE_PARAMS,
  run(seed, params): GeneratedMesh {
    const p = params as KitPieceParams;
    if ((KIT_LEDGE_KINDS as readonly string[]).includes(p.piece)) {
      const random = new SeededRandom(deriveSeed(seed, "variant", p.variant));
      return natureMesh(kitLedgeParts(p, random), natureBakeOf, kitSockets(p), { seed });
    }
    const part = kitPieceMesh(p, seed);
    return finishMesh([part], kitSockets(p), { seed });
  },
});
