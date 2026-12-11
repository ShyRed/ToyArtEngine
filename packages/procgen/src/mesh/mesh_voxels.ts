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
 *
 * Speed (M23 §9.1, exact: the same samples mark the same cells): a row's `a + ab·u` is computed
 * once per row and the `j / steps` table only when `steps` changes, and a triangle whose corners
 * lie half a cell or more inside the grid skips the per-sample bounds test.
 */
function rasterizePart(part: MeshData, grid: VoxelGrid): void {
  const { nx, ny, nz, originX, originY, originZ, cell, distance } = grid;
  const p = part.positions;
  const indices = part.indices;
  const inverse = 1 / cell;
  // `j / steps` per sample row, refilled when `steps` changes (neighbouring triangles are alike);
  // sized for a triangle spanning the grid's diagonal, so it only grows for a triangle outside the
  // bounds the grid was built for.
  let fractions = new Float64Array(
    Math.ceil(Math.sqrt(nx * nx + ny * ny + nz * nz) / SAMPLE_SPACING_CELLS) + 2,
  );
  let fractionSteps = -1;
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
    if (steps !== fractionSteps) {
      if (fractions.length <= steps) fractions = new Float64Array(steps * 2);
      for (let j = 0; j <= steps; j++) fractions[j] = j / steps;
      fractionSteps = steps;
    }
    // Every sample lies in the triangle (up to rounding far below half a cell).
    const inside = cornersInside(ax, abx, acx, nx) && cornersInside(ay, aby, acy, ny) &&
      cornersInside(az, abz, acz, nz);
    for (let i = 0; i <= steps; i++) {
      const u = fractions[i];
      const rowX = ax + abx * u, rowY = ay + aby * u, rowZ = az + abz * u;
      const last = steps - i;
      if (inside) {
        for (let j = 0; j <= last; j++) {
          const v = fractions[j];
          const x = rowX + acx * v, y = rowY + acy * v, z = rowZ + acz * v;
          distance[((z | 0) * ny + (y | 0)) * nx + (x | 0)] = 0;
        }
      } else {
        for (let j = 0; j <= last; j++) {
          const v = fractions[j];
          const x = rowX + acx * v, y = rowY + acy * v, z = rowZ + acz * v;
          if (!(x >= 0 && y >= 0 && z >= 0 && x < nx && y < ny && z < nz)) continue;
          distance[((z | 0) * ny + (y | 0)) * nx + (x | 0)] = 0;
        }
      }
    }
  }
}

/** Whether a triangle's corners on one axis (`a`, `a + ab`, `a + ac`) lie in `[0.5, size − 0.5)`. */
function cornersInside(a: number, ab: number, ac: number, size: number): boolean {
  const b = a + ab, c = a + ac;
  return a >= 0.5 && b >= 0.5 && c >= 0.5 && a < size - 0.5 && b < size - 0.5 && c < size - 0.5;
}

/** The chamfer weights as float32 (the distance field's precision). */
const W1 = 1;
const W2 = Math.fround(SQRT2);
const W3 = Math.fround(SQRT3);

/**
 * The smallest of `d[index]` and its 13 already-visited neighbours plus their weights: the
 * previous slice (`s`) in full and the previous row (`r`) and column (`c`) of this slice. Signs
 * of `s`, `r`, `c` pick the pass (negative = forward). Unrolled: a neighbour table cost twice as
 * much (M21 §10 budget).
 */
function relaxed(d: Float32Array, index: number, s: number, r: number, c: number): number {
  let best = d[index];
  const p = index + s;
  let k = d[p] + W1;
  if (k < best) best = k;
  k = d[p - c] + W2;
  if (k < best) best = k;
  k = d[p + c] + W2;
  if (k < best) best = k;
  k = d[p - r] + W2;
  if (k < best) best = k;
  k = d[p + r] + W2;
  if (k < best) best = k;
  k = d[p - r - c] + W3;
  if (k < best) best = k;
  k = d[p - r + c] + W3;
  if (k < best) best = k;
  k = d[p + r - c] + W3;
  if (k < best) best = k;
  k = d[p + r + c] + W3;
  if (k < best) best = k;
  const q = index + r;
  k = d[q] + W1;
  if (k < best) best = k;
  k = d[q - c] + W2;
  if (k < best) best = k;
  k = d[q + c] + W2;
  if (k < best) best = k;
  k = d[index + c] + W1;
  if (k < best) best = k;
  return best;
}

/**
 * Two-pass 3×3×3 chamfer distance (weights 1, √2, √3) in place; occupied cells hold 0. The
 * outermost layer of cells (never occupied: the grid is padded) is set to 1 instead, so a ray
 * there takes small steps and leaves the grid.
 */
function chamferDistance(d: Float32Array, nx: number, ny: number, nz: number): void {
  const slice = nx * ny;
  for (let z = 1; z < nz - 1; z++) {
    for (let y = 1; y < ny - 1; y++) {
      let index = (z * ny + y) * nx + 1;
      for (let x = 1; x < nx - 1; x++, index++) {
        if (d[index] !== 0) d[index] = relaxed(d, index, -slice, -nx, -1);
      }
    }
  }
  for (let z = nz - 2; z >= 1; z--) {
    for (let y = ny - 2; y >= 1; y--) {
      let index = (z * ny + y) * nx + nx - 2;
      for (let x = nx - 2; x >= 1; x--, index--) {
        if (d[index] !== 0) d[index] = relaxed(d, index, slice, nx, 1);
      }
    }
  }
  for (let z = 0; z < nz; z++) {
    const outerSlice = z === 0 || z === nz - 1;
    for (let y = 0; y < ny; y++) {
      const row = (z * ny + y) * nx;
      if (outerSlice || y === 0 || y === ny - 1) {
        d.fill(1, row, row + nx);
      } else {
        d[row] = 1;
        d[row + nx - 1] = 1;
      }
    }
  }
}
