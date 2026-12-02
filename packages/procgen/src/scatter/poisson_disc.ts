/**
 * Poisson-disc sampling (PROC-11; M11 contract §8): Bridson's algorithm with k = 30, seeded.
 *
 * @module
 */

import type { SeededRandom } from "@toyart/core";

/** Candidates tried around an active point before it retires (Bridson's k). */
export const POISSON_ATTEMPTS = 30;
/** Hard cap on generated points, whatever the area (keeps a worker job bounded). */
export const POISSON_HARD_LIMIT = 200_000;

/**
 * Points in [−width/2, width/2] × [−depth/2, depth/2], no two closer than `minDistance`, as
 * 2 floats per point (x, z) in generation order. The first point and every candidate come from
 * `random`, so the same random state gives the same points.
 */
export function poissonDisc(
  random: SeededRandom,
  o: { readonly width: number; readonly depth: number; readonly minDistance: number },
): Float32Array {
  const { width, depth, minDistance: r } = o;
  if (!(width > 0) || !(depth > 0) || !(r > 0)) return new Float32Array(0);
  const cell = r / Math.SQRT2;
  const columns = Math.max(1, Math.ceil(width / cell));
  const rows = Math.max(1, Math.ceil(depth / cell));
  const grid = new Int32Array(columns * rows).fill(-1);
  const xs: number[] = [];
  const zs: number[] = [];
  const active: number[] = [];
  const add = (x: number, z: number) => {
    const index = xs.length;
    xs.push(x);
    zs.push(z);
    active.push(index);
    grid[gridIndex(x, z)] = index;
  };
  const gridIndex = (x: number, z: number) =>
    Math.min(rows - 1, Math.floor(z / cell)) * columns +
    Math.min(columns - 1, Math.floor(x / cell));
  const fits = (x: number, z: number): boolean => {
    if (x < 0 || x >= width || z < 0 || z >= depth) return false;
    const column = Math.floor(x / cell), row = Math.floor(z / cell);
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const c = column + dx, rr = row + dz;
        if (c < 0 || rr < 0 || c >= columns || rr >= rows) continue;
        const other = grid[rr * columns + c];
        if (other >= 0 && Math.hypot(xs[other] - x, zs[other] - z) < r) return false;
      }
    }
    return true;
  };
  add(random.float() * width, random.float() * depth);
  while (active.length > 0 && xs.length < POISSON_HARD_LIMIT) {
    const slot = random.int(0, active.length - 1);
    const source = active[slot];
    let placed = false;
    for (let attempt = 0; attempt < POISSON_ATTEMPTS; attempt++) {
      const angle = random.float() * Math.PI * 2;
      const distance = r * (1 + random.float());
      const x = xs[source] + Math.cos(angle) * distance;
      const z = zs[source] + Math.sin(angle) * distance;
      if (!fits(x, z)) continue;
      add(x, z);
      placed = true;
      break;
    }
    if (!placed) {
      active[slot] = active[active.length - 1];
      active.pop();
    }
  }
  const out = new Float32Array(xs.length * 2);
  for (let i = 0; i < xs.length; i++) {
    out[i * 2] = xs[i] - width / 2;
    out[i * 2 + 1] = zs[i] - depth / 2;
  }
  return out;
}
