/**
 * Per-vertex curvature of {@link computeMeshDetail} (M21 contract §10, PROC-34): vertices at the
 * same position are welded (hard edges split normals, the weld joins them again), each weld gets
 * the average of its vertices' normals, and its curvature is the mean over its mesh edges of
 * `dot(n_j − n_i, p_j − p_i) / |p_j − p_i|²` (1/m, exactly 1/r on a sphere of radius r; convex > 0),
 * mapped to −1..1 by `tanh(k · CURVATURE_SCALE_M)`. Internal; pure.
 *
 * @module
 */

import { hypot3 } from "./hypot3.ts";
import type { MeshData } from "./mesh_data.ts";

/** Radius-to-curvature scale, meters (TUNED): a 10 cm rounded edge maps to tanh(1) ≈ 0.76. */
export const CURVATURE_SCALE_M = 0.1;
/** Weld tolerance, meters (positions closer than this share a weld). */
const WELD_M = 1e-3;
/** Quantized coordinates per axis fit in 17 bits, so a key of three fits in a double exactly. */
const WELD_LEVELS = 131071;

/** Writes the curvature (−1..1) of every vertex of `part` into `out[vertex]`. */
export function vertexCurvature(part: MeshData, out: Float32Array): void {
  const p = part.positions;
  const n = part.normals;
  const vertexCount = p.length / 3;
  const weldOf = weldVertices(p, vertexCount);
  const welds = weldOf.count;
  const id = weldOf.ids;
  // Smooth normal and representative position per weld.
  const normal = new Float64Array(welds * 3);
  const position = new Float64Array(welds * 3);
  for (let v = 0; v < vertexCount; v++) {
    const w = id[v] * 3;
    normal[w] += n[v * 3];
    normal[w + 1] += n[v * 3 + 1];
    normal[w + 2] += n[v * 3 + 2];
    position[w] = p[v * 3];
    position[w + 1] = p[v * 3 + 1];
    position[w + 2] = p[v * 3 + 2];
  }
  for (let w = 0; w < welds * 3; w += 3) {
    const length = hypot3(normal[w], normal[w + 1], normal[w + 2]);
    if (length > 1e-9) {
      normal[w] /= length;
      normal[w + 1] /= length;
      normal[w + 2] /= length;
    }
  }
  const sum = new Float64Array(welds);
  const count = new Uint32Array(welds);
  const edge = (i: number, j: number) => {
    if (i === j) return;
    const a = i * 3, b = j * 3;
    const dx = position[b] - position[a];
    const dy = position[b + 1] - position[a + 1];
    const dz = position[b + 2] - position[a + 2];
    const lengthSq = dx * dx + dy * dy + dz * dz;
    if (lengthSq < 1e-12) return;
    const k = ((normal[b] - normal[a]) * dx + (normal[b + 1] - normal[a + 1]) * dy +
      (normal[b + 2] - normal[a + 2]) * dz) / lengthSq;
    sum[i] += k;
    sum[j] += k;
    count[i]++;
    count[j]++;
  };
  const indices = part.indices;
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = id[indices[t]], b = id[indices[t + 1]], c = id[indices[t + 2]];
    edge(a, b);
    edge(b, c);
    edge(c, a);
  }
  for (let v = 0; v < vertexCount; v++) {
    const w = id[v];
    out[v] = count[w] === 0 ? 0 : Math.tanh((sum[w] / count[w]) * CURVATURE_SCALE_M);
  }
}

/**
 * Weld ids per vertex (positions within {@link WELD_M} share one; ids in first-seen order), and
 * the weld count. Exported for its test.
 */
export function weldVertices(
  p: Float32Array,
  vertexCount: number,
): { ids: Uint32Array; count: number } {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxExtent = 0;
  for (let i = 0; i < p.length; i += 3) {
    if (p[i] < minX) minX = p[i];
    if (p[i + 1] < minY) minY = p[i + 1];
    if (p[i + 2] < minZ) minZ = p[i + 2];
  }
  for (let i = 0; i < p.length; i += 3) {
    maxExtent = Math.max(maxExtent, p[i] - minX, p[i + 1] - minY, p[i + 2] - minZ);
  }
  const step = Math.max(WELD_M, maxExtent / WELD_LEVELS);
  const ids = new Uint32Array(vertexCount);
  // A spatial hash of the quantized cells (open addressing, linear probing): slot → weld + 1.
  let capacity = 16;
  while (capacity < vertexCount * 2) capacity *= 2;
  const mask = capacity - 1;
  const slots = new Int32Array(capacity);
  const cells = new Int32Array(vertexCount * 3); // quantized cell of each weld
  let count = 0;
  for (let v = 0; v < vertexCount; v++) {
    const qx = Math.round((p[v * 3] - minX) / step);
    const qy = Math.round((p[v * 3 + 1] - minY) / step);
    const qz = Math.round((p[v * 3 + 2] - minZ) / step);
    let slot = (Math.imul(qx, 73856093) ^ Math.imul(qy, 19349663) ^ Math.imul(qz, 83492791)) &
      mask;
    let weld = -1;
    while (slots[slot] !== 0) {
      const candidate = slots[slot] - 1, c = candidate * 3;
      if (cells[c] === qx && cells[c + 1] === qy && cells[c + 2] === qz) {
        weld = candidate;
        break;
      }
      slot = (slot + 1) & mask;
    }
    if (weld < 0) {
      weld = count++;
      slots[slot] = weld + 1;
      cells[weld * 3] = qx;
      cells[weld * 3 + 1] = qy;
      cells[weld * 3 + 2] = qz;
    }
    ids[v] = weld;
  }
  return { ids, count };
}
