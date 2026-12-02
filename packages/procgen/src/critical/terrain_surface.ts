/**
 * The top surface of `terrainDressing@1` (M12 §12.1): one vertex per used sample with a smooth
 * normal and its material's Palette Slot; a cell whose corners share one slot is one quad over
 * shared vertices, a mixed cell is split into its corners' regions with a bevelled centre in the
 * cell's most common slot (vertex colors only, no texture). A mixed cell's points take their height
 * and normal from the bilinear blend of the cell's four corner samples, so its edges are the same
 * straight lines as a neighbouring uniform quad's, at every sampling step (no T-junction cracks).
 *
 * Coordinates are local to the Chunk centre: x, z in [−32, 32]; y is the absolute height.
 *
 * @module
 */

import { CRITICAL_CHUNK_SIZE_M, type TerrainField } from "@toyart/core";
import type { MeshBuilder } from "../mesh/mesh_builder.ts";

/** Palette Slot name per material index of the terrain. */
export type TerrainSlots = readonly string[];

const HALF = CRITICAL_CHUNK_SIZE_M / 2;
/** How far a corner region's inner point may move toward the corner at bevel 1 (never all the way). */
const MAX_BEVEL_REACH = 0.9;

/** A point of a cell in cell coordinates (0..1 along x and z). */
interface CellPoint {
  readonly u: number;
  readonly v: number;
}

/** Adds the surface of `terrain` sampled at `indices` (both axes). */
export function addTerrainSurface(
  builder: MeshBuilder,
  terrain: TerrainField,
  indices: readonly number[],
  slots: TerrainSlots,
  bevel: number,
): void {
  const spacing = CRITICAL_CHUNK_SIZE_M / (terrain.samples - 1);
  const n = indices.length;
  const shared = new Int32Array(n * n).fill(-1);
  const slotIndex = (sx: number, sz: number) =>
    builder.slot(slots[terrain.materials[sz * terrain.samples + sx]]);
  const sharedVertex = (i: number, j: number): number => {
    const key = j * n + i;
    if (shared[key] < 0) {
      const sx = indices[i], sz = indices[j];
      shared[key] = builder.vertex(
        { x: sx * spacing - HALF, y: heightAt(terrain, sx, sz), z: sz * spacing - HALF },
        sampleNormal(terrain, sx, sz, spacing),
        { x: sx * spacing - HALF, y: sz * spacing - HALF },
        slotIndex(sx, sz),
      );
    }
    return shared[key];
  };
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const corners = [
        slotIndex(indices[i], indices[j]),
        slotIndex(indices[i + 1], indices[j]),
        slotIndex(indices[i], indices[j + 1]),
        slotIndex(indices[i + 1], indices[j + 1]),
      ];
      if (corners.every((slot) => slot === corners[0])) {
        builder.quad(
          sharedVertex(i, j),
          sharedVertex(i, j + 1),
          sharedVertex(i + 1, j + 1),
          sharedVertex(i + 1, j),
        );
        continue;
      }
      const cell = {
        x0: indices[i] * spacing - HALF,
        z0: indices[j] * spacing - HALF,
        width: (indices[i + 1] - indices[i]) * spacing,
        depth: (indices[j + 1] - indices[j]) * spacing,
        samples: [indices[i], indices[i + 1], indices[j], indices[j + 1]] as const,
        spacing,
      };
      addMixedCell(builder, terrain, cell, corners, bevel);
    }
  }
}

/**
 * A mixed cell: each corner keeps the region between it, its two edge midpoints and its bevel
 * point; the octagon left in the middle takes the cell's most common slot.
 */
function addMixedCell(
  builder: MeshBuilder,
  terrain: TerrainField,
  cell: {
    readonly x0: number;
    readonly z0: number;
    readonly width: number;
    readonly depth: number;
    /** The corner samples: x of the left and right column, z of the near and far row. */
    readonly samples: readonly [number, number, number, number];
    readonly spacing: number;
  },
  corners: readonly number[],
  bevel: number,
): void {
  const [sx0, sx1, sz0, sz1] = cell.samples;
  const heights = [
    heightAt(terrain, sx0, sz0),
    heightAt(terrain, sx1, sz0),
    heightAt(terrain, sx0, sz1),
    heightAt(terrain, sx1, sz1),
  ];
  const normals = [
    sampleNormal(terrain, sx0, sz0, cell.spacing),
    sampleNormal(terrain, sx1, sz0, cell.spacing),
    sampleNormal(terrain, sx0, sz1, cell.spacing),
    sampleNormal(terrain, sx1, sz1, cell.spacing),
  ];
  // bevel 0: every bevel point is the centre (a hard split into quadrants); larger bevels pull
  // them toward their corners, widening the blended middle.
  const toCentre = 1 - MAX_BEVEL_REACH * bevel;
  const cornerPoints: readonly CellPoint[] = [
    { u: 0, v: 0 },
    { u: 1, v: 0 },
    { u: 0, v: 1 },
    { u: 1, v: 1 },
  ];
  const bevelPoints = cornerPoints.map(({ u, v }) => ({
    u: u + (0.5 - u) * toCentre,
    v: v + (0.5 - v) * toCentre,
  }));
  const vertex = (point: CellPoint, slot: number) => {
    const x = cell.x0 + point.u * cell.width;
    const z = cell.z0 + point.v * cell.depth;
    const mix = (a: number, b: number, c: number, d: number) =>
      (a * (1 - point.u) + b * point.u) * (1 - point.v) +
      (c * (1 - point.u) + d * point.u) * point.v;
    const nx = mix(normals[0].x, normals[1].x, normals[2].x, normals[3].x);
    const ny = mix(normals[0].y, normals[1].y, normals[2].y, normals[3].y);
    const nz = mix(normals[0].z, normals[1].z, normals[2].z, normals[3].z);
    const length = Math.hypot(nx, ny, nz);
    return builder.vertex(
      { x, y: mix(heights[0], heights[1], heights[2], heights[3]), z },
      { x: nx / length, y: ny / length, z: nz / length },
      { x, y: z },
      slot,
    );
  };
  const triangle = (a: CellPoint, b: CellPoint, c: CellPoint, slot: number) => {
    // Counter-clockwise seen from +Y: a negative signed area in (x, z).
    const area = (b.u - a.u) * (c.v - a.v) * cell.width * cell.depth -
      (c.u - a.u) * (b.v - a.v) * cell.width * cell.depth;
    if (Math.abs(area) < 1e-9) return; // bevel 0 collapses the middle octagon
    const [first, second] = area > 0 ? [c, b] : [b, c];
    builder.triangle(vertex(a, slot), vertex(first, slot), vertex(second, slot));
  };
  const edges: readonly (readonly [CellPoint, CellPoint])[] = [
    [{ u: 0.5, v: 0 }, { u: 0, v: 0.5 }],
    [{ u: 0.5, v: 0 }, { u: 1, v: 0.5 }],
    [{ u: 0, v: 0.5 }, { u: 0.5, v: 1 }],
    [{ u: 1, v: 0.5 }, { u: 0.5, v: 1 }],
  ];
  for (let k = 0; k < 4; k++) {
    const [first, second] = edges[k];
    triangle(cornerPoints[k], first, bevelPoints[k], corners[k]);
    triangle(cornerPoints[k], bevelPoints[k], second, corners[k]);
  }
  const middle = dominant(corners);
  const ring: CellPoint[] = [
    { u: 0.5, v: 0 },
    bevelPoints[1],
    { u: 1, v: 0.5 },
    bevelPoints[3],
    { u: 0.5, v: 1 },
    bevelPoints[2],
    { u: 0, v: 0.5 },
    bevelPoints[0],
  ];
  const centre = { u: 0.5, v: 0.5 };
  for (let k = 0; k < ring.length; k++) {
    triangle(centre, ring[k], ring[(k + 1) % ring.length], middle);
  }
}

/** The most common slot of the four corners (ties: the earliest corner). */
function dominant(corners: readonly number[]): number {
  let best = corners[0];
  let bestCount = 0;
  for (const slot of corners) {
    const count = corners.filter((other) => other === slot).length;
    if (count > bestCount) {
      best = slot;
      bestCount = count;
    }
  }
  return best;
}

function heightAt(terrain: TerrainField, sx: number, sz: number): number {
  return terrain.heights[sz * terrain.samples + sx];
}

/** The unit normal at a sample from central differences (one-sided at the edges). */
export function sampleNormal(
  terrain: TerrainField,
  sx: number,
  sz: number,
  spacing: number,
): { x: number; y: number; z: number } {
  const last = terrain.samples - 1;
  const x0 = Math.max(0, sx - 1), x1 = Math.min(last, sx + 1);
  const z0 = Math.max(0, sz - 1), z1 = Math.min(last, sz + 1);
  const dx = (heightAt(terrain, x1, sz) - heightAt(terrain, x0, sz)) / ((x1 - x0) * spacing);
  const dz = (heightAt(terrain, sx, z1) - heightAt(terrain, sx, z0)) / ((z1 - z0) * spacing);
  const length = Math.hypot(dx, 1, dz);
  return { x: -dx / length, y: 1 / length, z: -dz / length };
}
