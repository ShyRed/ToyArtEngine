/**
 * The edge skirts of `terrainDressing@1` (M12 §12.1): on all four Chunk edges, vertical quads from
 * the surface down to the lowest edge sample minus `skirt` metres, in the `soil` slot, facing out.
 * They hide the gap a camera sees between neighbouring Chunks or at the Level's border.
 *
 * @module
 */

import { CRITICAL_CHUNK_SIZE_M, type TerrainField } from "@toyart/core";
import type { MeshBuilder } from "../mesh/mesh_builder.ts";

const HALF = CRITICAL_CHUNK_SIZE_M / 2;

/** One Chunk edge: the samples along it and its outward direction. */
interface Edge {
  readonly sample: (k: number) => { readonly sx: number; readonly sz: number };
  readonly outward: { readonly x: number; readonly z: number };
}

/** The lowest height of every edge sample (full resolution). */
export function lowestEdgeHeight(terrain: TerrainField): number {
  const last = terrain.samples - 1;
  let lowest = Infinity;
  for (let k = 0; k <= last; k++) {
    for (const [sx, sz] of [[k, 0], [k, last], [0, k], [last, k]]) {
      lowest = Math.min(lowest, terrain.heights[sz * terrain.samples + sx]);
    }
  }
  return lowest;
}

/** Adds the four skirts at the samples `indices` with Palette Slot `slot`. */
export function addTerrainSkirts(
  builder: MeshBuilder,
  terrain: TerrainField,
  indices: readonly number[],
  slot: number,
  skirt: number,
): void {
  const last = terrain.samples - 1;
  const spacing = CRITICAL_CHUNK_SIZE_M / last;
  const bottom = lowestEdgeHeight(terrain) - skirt;
  const edges: readonly Edge[] = [
    { sample: (k) => ({ sx: k, sz: 0 }), outward: { x: 0, z: -1 } },
    { sample: (k) => ({ sx: k, sz: last }), outward: { x: 0, z: 1 } },
    { sample: (k) => ({ sx: 0, sz: k }), outward: { x: -1, z: 0 } },
    { sample: (k) => ({ sx: last, sz: k }), outward: { x: 1, z: 0 } },
  ];
  for (const edge of edges) {
    const normal = { x: edge.outward.x, y: 0, z: edge.outward.z };
    for (let m = 0; m < indices.length - 1; m++) {
      const a = edge.sample(indices[m]);
      const b = edge.sample(indices[m + 1]);
      const ax = a.sx * spacing - HALF, az = a.sz * spacing - HALF;
      const bx = b.sx * spacing - HALF, bz = b.sz * spacing - HALF;
      const ay = terrain.heights[a.sz * terrain.samples + a.sx];
      const by = terrain.heights[b.sz * terrain.samples + b.sx];
      // Along the edge, u runs from a to b; the quad faces outward when (b − a) × down points out.
      const along = { x: bx - ax, z: bz - az };
      const facesOut = along.z * edge.outward.x - along.x * edge.outward.z > 0;
      const [p, q] = facesOut ? [a, b] : [b, a];
      const px = p.sx * spacing - HALF, pz = p.sz * spacing - HALF;
      const qx = q.sx * spacing - HALF, qz = q.sz * spacing - HALF;
      const py = p === a ? ay : by;
      const qy = q === a ? ay : by;
      const u = (x: number, z: number) => Math.abs(edge.outward.x) > 0 ? z : x;
      const topP = builder.vertex({ x: px, y: py, z: pz }, normal, { x: u(px, pz), y: py }, slot);
      const topQ = builder.vertex({ x: qx, y: qy, z: qz }, normal, { x: u(qx, qz), y: qy }, slot);
      const lowQ = builder.vertex({ x: qx, y: bottom, z: qz }, normal, {
        x: u(qx, qz),
        y: bottom,
      }, slot);
      const lowP = builder.vertex({ x: px, y: bottom, z: pz }, normal, {
        x: u(px, pz),
        y: bottom,
      }, slot);
      builder.quad(topP, topQ, lowQ, lowP);
    }
  }
}
