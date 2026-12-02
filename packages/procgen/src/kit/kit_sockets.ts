/**
 * Kit Piece sockets (PROC-06; M11 contract §9.3): edge midpoints at half height, the top and
 * bottom face centers, and the opening of a wall with a door or window.
 *
 * @module
 */

import type { MeshSocket } from "../mesh/mesh_data.ts";
import type { KitPieceParams } from "./kit_piece_params.ts";
import { OPENING_SIZES } from "./kit_wall_meshes.ts";

/**
 * Sockets `north` (−Z), `east` (+X), `south` (+Z), `west` (−X) at the cell edge midpoints at
 * half height with outward normals; `top` and `bottom` at the centers of the top and bottom
 * faces; walls with an opening add `opening` at the opening's center on the front (+Z) face.
 */
export function kitSockets(p: KitPieceParams): MeshSocket[] {
  const c = p.cellSize / 2;
  const mid = p.height / 2;
  const sockets: MeshSocket[] = [
    { name: "north", position: { x: 0, y: mid, z: -c }, normal: { x: 0, y: 0, z: -1 } },
    { name: "east", position: { x: c, y: mid, z: 0 }, normal: { x: 1, y: 0, z: 0 } },
    { name: "south", position: { x: 0, y: mid, z: c }, normal: { x: 0, y: 0, z: 1 } },
    { name: "west", position: { x: -c, y: mid, z: 0 }, normal: { x: -1, y: 0, z: 0 } },
    { name: "top", position: { x: 0, y: p.height, z: 0 }, normal: { x: 0, y: 1, z: 0 } },
    { name: "bottom", position: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: -1, z: 0 } },
  ];
  if ((p.piece === "wall") && p.opening !== "none") {
    const size = OPENING_SIZES[p.opening];
    const y = ((size.bottom + size.top) / 2) * p.height;
    const z = Math.min(p.thickness, p.cellSize) / 2;
    sockets.push({ name: "opening", position: { x: 0, y, z }, normal: { x: 0, y: 0, z: 1 } });
  }
  return sockets;
}
