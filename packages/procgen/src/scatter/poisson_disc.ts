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

/** The 5 × 5 cell offsets (dx, dz) a candidate is checked against, nearest ring first. */
const NEIGHBOUR_CELLS: Int8Array = (() => {
  const offsets: [number, number][] = [];
  for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) offsets.push([dx, dz]);
  offsets.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
  return Int8Array.from(offsets.flat());
})();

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
  // At most one point per cell: typed arrays sized once, no growth while sampling.
  const capacity = Math.min(columns * rows, POISSON_HARD_LIMIT);
  const xs = new Float64Array(capacity);
  const zs = new Float64Array(capacity);
  const active = new Int32Array(capacity);
  let count = 0;
  let activeCount = 0;
  const rr = r * r;
  const add = (x: number, z: number) => {
    xs[count] = x;
    zs[count] = z;
    active[activeCount++] = count;
    grid[
      Math.min(rows - 1, Math.floor(z / cell)) * columns +
      Math.min(columns - 1, Math.floor(x / cell))
    ] = count;
    count++;
  };
  /**
   * True when (x, z) is inside the area and no point lies closer than r (squared distances). The
   * nearest cells come first ({@link NEIGHBOUR_CELLS}): most candidates are rejected there.
   */
  const fits = (x: number, z: number): boolean => {
    if (x < 0 || x >= width || z < 0 || z >= depth) return false;
    const column = Math.floor(x / cell), row = Math.floor(z / cell);
    for (let i = 0; i < NEIGHBOUR_CELLS.length; i += 2) {
      const c = column + NEIGHBOUR_CELLS[i], cz = row + NEIGHBOUR_CELLS[i + 1];
      if (c < 0 || cz < 0 || c >= columns || cz >= rows) continue;
      const other = grid[cz * columns + c];
      if (other < 0) continue;
      const dx = xs[other] - x, dz = zs[other] - z;
      if (dx * dx + dz * dz < rr) return false;
    }
    return true;
  };
  add(random.float() * width, random.float() * depth);
  while (activeCount > 0 && count < capacity) {
    const slot = random.int(0, activeCount - 1);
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
    if (!placed) active[slot] = active[--activeCount];
  }
  const out = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    out[i * 2] = xs[i] - width / 2;
    out[i * 2 + 1] = zs[i] - depth / 2;
  }
  return out;
}
