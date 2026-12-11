/**
 * Generated mesh detail (M21 contract §10, PROC-34): per-vertex hemisphere AO, curvature and edge
 * wear in `MeshData.detail`, computed in the Generation Pool across every part of a mesh.
 *
 * - **AO**: every part's triangles are rasterized into one voxel shell (`mesh_voxels.ts`, `grid`
 *   cells on the longest axis); from each vertex `rays` cosine-weighted rays march the grid's
 *   distance field up to `reach` × the bounds diagonal, the ground plane at the bounds' lowest y
 *   occluding too (`mesh_ao.ts`, with the open probe of {@link PROBE_RAYS}).
 * - **Curvature**: from welded neighbour normals (`mesh_curvature.ts`), −1..1, convex > 0.
 * - **Wear**: `smoothstep(wearThreshold, wearThreshold + WEAR_RAMP, curvature)` × seeded value
 *   noise at {@link WEAR_NOISE_PER_M}, 0..1.
 *
 * Pure: a function of the mesh and the options only. A change of its values bumps
 * `MESH_DETAIL_VERSION` (`mesh_detail_version.ts`), which every Generation Cache key carries.
 *
 * @module
 */

import type { GeneratedMesh } from "./mesh_data.ts";
import { MESH_DETAIL_STRIDE } from "./mesh_data.ts";
import { AoTracer } from "./mesh_ao.ts";
import { vertexCurvature } from "./mesh_curvature.ts";
import { voxelizeParts } from "./mesh_voxels.ts";
import { valueNoise3 } from "./noise.ts";

export { AO_BIAS_CELLS, PROBE_RAYS } from "./mesh_ao.ts";

/** Options of {@link computeMeshDetail}; every field has a TUNED default. */
export interface MeshDetailOptions {
  /**
   * Rays per vertex (TUNED 12, M23 §9.1: mean AO error 0.0197 against a converged 256-ray
   * reference; M21's 16 rays measured 0.0213, 8 rays now measure 0.0214).
   */
  rays?: number;
  /** Voxel grid cells on the longest axis (TUNED 32). */
  grid?: number;
  /** Max ray length as a fraction of the bounds diagonal (TUNED 0.35). */
  reach?: number;
  /** Edge wear: the curvature threshold above which wear starts (TUNED 0.25). */
  wearThreshold?: number;
  /** Edge wear: the noise seed (default 0). */
  seed?: number;
}

/** The TUNED defaults of {@link MeshDetailOptions}. */
export const MESH_DETAIL_DEFAULTS = Object.freeze({
  rays: 12,
  grid: 32,
  reach: 0.35,
  wearThreshold: 0.25,
  seed: 0,
});

/** Curvature span over which wear ramps from 0 to full. */
export const WEAR_RAMP = 0.35;
/** Wear noise frequency, cycles per meter. */
export const WEAR_NOISE_PER_M = 6;

/**
 * Pure over its input (writes only `detail` of every part, in place): hemisphere AO by voxel ray
 * march, curvature from neighbour normals, wear from convexity × noise. The other parts of `mesh`
 * occlude each part.
 */
export function computeMeshDetail(mesh: GeneratedMesh, options: MeshDetailOptions = {}): void {
  traceMeshDetail(mesh, options, true);
}

/**
 * {@link computeMeshDetail} with the open probe switched: `openProbe` false traces every ray of
 * every vertex, the converged reference the AO error is measured against (`mesh_detail_test.ts`,
 * M23 §9.1). Internal: not exported from the package.
 */
export function traceMeshDetail(
  mesh: GeneratedMesh,
  options: MeshDetailOptions,
  openProbe: boolean,
): void {
  const rays = Math.max(1, Math.round(options.rays ?? MESH_DETAIL_DEFAULTS.rays));
  const grid = Math.max(1, Math.round(options.grid ?? MESH_DETAIL_DEFAULTS.grid));
  const reach = Math.max(0, options.reach ?? MESH_DETAIL_DEFAULTS.reach);
  const wearThreshold = options.wearThreshold ?? MESH_DETAIL_DEFAULTS.wearThreshold;
  const seed = (options.seed ?? MESH_DETAIL_DEFAULTS.seed) >>> 0;
  const bounds = partsBounds(mesh);
  if (bounds === null) return;
  const [min, max] = bounds;
  const voxels = voxelizeParts(mesh.parts, min, max, grid);
  const diagonal = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  const reachCells = (reach * diagonal) / voxels.cell;
  const tracer = reachCells > 0
    ? new AoTracer(voxels, rays, reachCells, min[1], seed, openProbe)
    : null;
  let vertexBase = 0;
  for (const part of mesh.parts) {
    const vertexCount = part.positions.length / 3;
    const curvature = new Float32Array(vertexCount);
    vertexCurvature(part, curvature);
    const p = part.positions, n = part.normals, detail = part.detail;
    for (let v = 0; v < vertexCount; v++) {
      const ao = tracer === null ? 1 : tracer.vertexAo(p, n, v, vertexBase + v);
      const k = curvature[v];
      const ramp = smoothstep(wearThreshold, wearThreshold + WEAR_RAMP, k);
      const noise = ramp > 0
        ? 0.5 + 0.5 * valueNoise3(
              seed,
              p[v * 3] * WEAR_NOISE_PER_M,
              p[v * 3 + 1] * WEAR_NOISE_PER_M,
              p[v * 3 + 2] * WEAR_NOISE_PER_M,
            )
        : 0;
      const o = v * MESH_DETAIL_STRIDE;
      detail[o] = ao;
      detail[o + 1] = k;
      detail[o + 2] = clamp01(ramp * noise);
      detail[o + 3] = 0;
    }
    vertexBase += vertexCount;
  }
}

/** The axis-aligned bounds of every part's positions, or null for an empty mesh. */
function partsBounds(
  mesh: GeneratedMesh,
): [[number, number, number], [number, number, number]] | null {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const part of mesh.parts) {
    const p = part.positions;
    for (let i = 0; i < p.length; i += 3) {
      for (let axis = 0; axis < 3; axis++) {
        if (p[i + axis] < min[axis]) min[axis] = p[i + axis];
        if (p[i + axis] > max[axis]) max[axis] = p[i + axis];
      }
    }
  }
  return min[0] === Infinity ? null : [min, max];
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}
