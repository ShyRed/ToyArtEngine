/**
 * Scalloped rims and mesh deformation for the nature Generators (PROC-36; M21 contract §14.1):
 * leaf clumps, mushroom caps and ledges get rims of rounded lobes with soft notches. Internal.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type { MeshData } from "../mesh/mesh_data.ts";

/** Vertices closer than this share a welded normal (metres). */
const WELD_EPSILON = 1e-5;
/** Normals of welded vertices are averaged only when their original normals are this close. */
const HARD_EDGE_COS = 0.5;

/**
 * The radial factor of a scalloped rim at angle `theta`: rounded lobes (`count` of them) with soft
 * notches `depth` deep (0 = a circle). 1 at a lobe's crest, `1 − depth` in a notch.
 */
export function scallopFactor(theta: number, count: number, depth: number): number {
  if (count <= 0 || depth <= 0) return 1;
  return 1 - depth * (1 - Math.abs(Math.cos((count * theta) / 2)));
}

/**
 * A copy of `mesh` whose vertices `move` rewrote in place, with normals recomputed from the moved
 * triangles. Vertices on the same spot (lathe seams) share a normal unless their original normals
 * differ by more than 60° (hard edges stay hard).
 */
export function deformMesh(mesh: MeshData, move: (point: Vec3) => void): MeshData {
  const positions = mesh.positions.slice();
  const point = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < positions.length; i += 3) {
    point.x = positions[i];
    point.y = positions[i + 1];
    point.z = positions[i + 2];
    move(point);
    positions[i] = point.x;
    positions[i + 1] = point.y;
    positions[i + 2] = point.z;
  }
  return { ...mesh, positions, normals: weldedNormals(positions, mesh.indices, mesh.normals) };
}

/**
 * Scallops the rim of `mesh` around +Y: vertices near height `rimY` (Gaussian falloff of width
 * `band`) move radially by {@link scallopFactor}; `phase` turns the lobes.
 */
export function scallopRim(
  mesh: MeshData,
  options: {
    readonly count: number;
    readonly depth: number;
    readonly rimY: number;
    readonly band: number;
    readonly phase?: number;
  },
): MeshData {
  if (options.count <= 0 || options.depth <= 0) return mesh;
  const phase = options.phase ?? 0;
  return deformMesh(mesh, (p) => {
    const t = (p.y - options.rimY) / Math.max(1e-6, options.band);
    const weight = Math.exp(-t * t);
    const theta = Math.atan2(p.z, p.x) + phase;
    const factor = 1 + (scallopFactor(theta, options.count, options.depth) - 1) * weight;
    p.x *= factor;
    p.z *= factor;
  });
}

/** Smooth normals of an indexed triangle list, welded across coincident vertices (see above). */
function weldedNormals(
  positions: Float32Array,
  indices: Uint32Array,
  original: Float32Array,
): Float32Array {
  const vertexCount = positions.length / 3;
  const sums = new Float64Array(positions.length);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1];
    const uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1];
    const vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const v of [a, b, c]) {
      sums[v] += nx;
      sums[v + 1] += ny;
      sums[v + 2] += nz;
    }
  }
  const groups = new Map<string, number[]>();
  for (let v = 0; v < vertexCount; v++) {
    const key = [0, 1, 2].map((k) => Math.round(positions[v * 3 + k] / WELD_EPSILON)).join(",");
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [v]);
    else group.push(v);
  }
  const normals = new Float32Array(positions.length);
  for (const group of groups.values()) {
    for (const v of group) {
      let x = 0, y = 0, z = 0;
      for (const w of group) {
        const dot = original[v * 3] * original[w * 3] + original[v * 3 + 1] * original[w * 3 + 1] +
          original[v * 3 + 2] * original[w * 3 + 2];
        if (w !== v && dot < HARD_EDGE_COS) continue;
        x += sums[w * 3];
        y += sums[w * 3 + 1];
        z += sums[w * 3 + 2];
      }
      const length = Math.hypot(x, y, z);
      if (length < 1e-12) {
        normals[v * 3] = original[v * 3];
        normals[v * 3 + 1] = original[v * 3 + 1];
        normals[v * 3 + 2] = original[v * 3 + 2];
      } else {
        normals[v * 3] = x / length;
        normals[v * 3 + 1] = y / length;
        normals[v * 3 + 2] = z / length;
      }
    }
  }
  return normals;
}
