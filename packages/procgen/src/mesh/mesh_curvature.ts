/**
 * Per-vertex curvature of {@link computeMeshDetail} (M21 contract §10, PROC-34): vertices at the
 * same position are welded (hard edges split normals, the weld joins them again), each weld gets
 * the average of its vertices' normals, and its curvature is the mean over its mesh edges of
 * `dot(n_j − n_i, p_j − p_i) / |p_j − p_i|²` (1/m, exactly 1/r on a sphere of radius r; convex > 0),
 * mapped to −1..1 by `tanh(k · CURVATURE_SCALE_M)`. Internal; pure.
 *
 * @module
 */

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
    const length = Math.hypot(normal[w], normal[w + 1], normal[w + 2]);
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

/** Weld ids per vertex (positions within {@link WELD_M} share one), and the weld count. */
function weldVertices(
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
  const byKey = new Map<number, number>();
  for (let v = 0; v < vertexCount; v++) {
    const qx = Math.round((p[v * 3] - minX) / step);
    const qy = Math.round((p[v * 3 + 1] - minY) / step);
    const qz = Math.round((p[v * 3 + 2] - minZ) / step);
    const key = (qx * (WELD_LEVELS + 1) + qy) * (WELD_LEVELS + 1) + qz;
    let weld = byKey.get(key);
    if (weld === undefined) {
      weld = byKey.size;
      byKey.set(key, weld);
    }
    ids[v] = weld;
  }
  return { ids, count: byKey.size };
}
