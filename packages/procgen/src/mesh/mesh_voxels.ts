/**
 * The voxel occluder grid of {@link computeMeshDetail} (M21 contract §10, PROC-34): every part's
 * triangles rasterized into a surface shell of cubic cells, plus a chamfer distance field (in
 * cells) so rays skip empty space in a few steps. Internal; pure.
 *
 * @module
 */

import type { MeshData } from "./mesh_data.ts";

/** A surface voxel grid with a distance field, in cell units. */
export interface VoxelGrid {
  /** Cells along x, y and z. */
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  /** Mesh-space position of the grid corner (cell (0, 0, 0) starts here). */
  readonly originX: number;
  readonly originY: number;
  readonly originZ: number;
  /** Edge length of one cubic cell, meters. */
  readonly cell: number;
  /** Distance in cells from each cell's center to the nearest occupied cell (0 = occupied). */
  readonly distance: Float32Array;
}

/** Empty cells kept around the mesh, so rays start inside the grid. */
const PADDING_CELLS = 3;
/** Triangle sample spacing in cells (half a cell marks every crossed cell). */
const SAMPLE_SPACING_CELLS = 0.5;
const SQRT2 = Math.SQRT2;
const SQRT3 = Math.sqrt(3);

/**
 * Rasterizes the triangles of `parts` into a grid of `cells` cells on the longest axis of
 * `[min, max]` and computes its distance field.
 */
export function voxelizeParts(
  parts: readonly MeshData[],
  min: readonly [number, number, number],
  max: readonly [number, number, number],
  cells: number,
): VoxelGrid {
  const longest = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 1e-6);
  const cell = longest / Math.max(1, Math.round(cells));
  const size = (axis: number) =>
    Math.max(1, Math.ceil((max[axis] - min[axis]) / cell - 1e-9)) + 2 * PADDING_CELLS;
  const nx = size(0), ny = size(1), nz = size(2);
  const originX = min[0] - PADDING_CELLS * cell;
  const originY = min[1] - PADDING_CELLS * cell;
  const originZ = min[2] - PADDING_CELLS * cell;
  const distance = new Float32Array(nx * ny * nz).fill(Infinity);
  for (const part of parts) {
    rasterizePart(part, { nx, ny, nz, originX, originY, originZ, cell, distance });
  }
  chamferDistance(distance, nx, ny, nz);
  return { nx, ny, nz, originX, originY, originZ, cell, distance };
}

/**
 * Marks (distance 0) every cell a triangle of `part` passes through, by sampling it at half-cell
 * spacing. Samples outside the grid (never: the grid holds the bounds) are skipped.
 */
function rasterizePart(part: MeshData, grid: VoxelGrid): void {
  const { nx, ny, nz, originX, originY, originZ, cell, distance } = grid;
  const p = part.positions;
  const indices = part.indices;
  const inverse = 1 / cell;
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const ax = (p[a] - originX) * inverse;
    const ay = (p[a + 1] - originY) * inverse;
    const az = (p[a + 2] - originZ) * inverse;
    const abx = (p[b] - p[a]) * inverse, aby = (p[b + 1] - p[a + 1]) * inverse;
    const abz = (p[b + 2] - p[a + 2]) * inverse;
    const acx = (p[c] - p[a]) * inverse, acy = (p[c + 1] - p[a + 1]) * inverse;
    const acz = (p[c + 2] - p[a + 2]) * inverse;
    const bcx = acx - abx, bcy = acy - aby, bcz = acz - abz;
    const longestEdge = Math.sqrt(Math.max(
      abx * abx + aby * aby + abz * abz,
      acx * acx + acy * acy + acz * acz,
      bcx * bcx + bcy * bcy + bcz * bcz,
    ));
    const steps = Math.max(1, Math.ceil(longestEdge / SAMPLE_SPACING_CELLS));
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      for (let j = 0; i + j <= steps; j++) {
        const v = j / steps;
        const x = ax + abx * u + acx * v, y = ay + aby * u + acy * v, z = az + abz * u + acz * v;
        if (!(x >= 0 && y >= 0 && z >= 0 && x < nx && y < ny && z < nz)) continue;
        distance[((z | 0) * ny + (y | 0)) * nx + (x | 0)] = 0;
      }
    }
  }
}

/**
 * Two-pass 3×3×3 chamfer distance (weights 1, √2, √3) in place; occupied cells hold 0. The
 * outermost layer of cells (never occupied: the grid is padded) is set to 1 instead, so a ray
 * there takes small steps and leaves the grid.
 */
function chamferDistance(d: Float32Array, nx: number, ny: number, nz: number): void {
  const forward: number[] = [];
  const weights: number[] = [];
  for (let dz = -1; dz <= 0; dz++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dz === 0 && (dy > 0 || (dy === 0 && dx >= 0))) continue;
        forward.push((dz * ny + dy) * nx + dx);
        const axes = (dx !== 0 ? 1 : 0) + (dy !== 0 ? 1 : 0) + (dz !== 0 ? 1 : 0);
        weights.push(axes === 1 ? 1 : axes === 2 ? SQRT2 : SQRT3);
      }
    }
  }
  const offsets = Int32Array.from(forward);
  const steps = Float32Array.from(weights);
  const neighbours = offsets.length;
  for (let z = 1; z < nz - 1; z++) {
    for (let y = 1; y < ny - 1; y++) {
      let index = (z * ny + y) * nx + 1;
      for (let x = 1; x < nx - 1; x++, index++) {
        let best = d[index];
        if (best === 0) continue;
        for (let k = 0; k < neighbours; k++) {
          const candidate = d[index + offsets[k]] + steps[k];
          if (candidate < best) best = candidate;
        }
        d[index] = best;
      }
    }
  }
  for (let z = nz - 2; z >= 1; z--) {
    for (let y = ny - 2; y >= 1; y--) {
      let index = (z * ny + y) * nx + nx - 2;
      for (let x = nx - 2; x >= 1; x--, index--) {
        let best = d[index];
        if (best === 0) continue;
        for (let k = 0; k < neighbours; k++) {
          const candidate = d[index - offsets[k]] + steps[k];
          if (candidate < best) best = candidate;
        }
        d[index] = best;
      }
    }
  }
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        if (x === 0 || y === 0 || z === 0 || x === nx - 1 || y === ny - 1 || z === nz - 1) {
          d[(z * ny + y) * nx + x] = 1;
        }
      }
    }
  }
}
