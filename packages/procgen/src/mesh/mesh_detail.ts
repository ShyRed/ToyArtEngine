/**
 * Generated mesh detail (M21 contract §10, PROC-34): per-vertex hemisphere AO, curvature and edge
 * wear in `MeshData.detail`, computed in the Generation Pool across every part of a mesh.
 *
 * - **AO**: every part's triangles are rasterized into one voxel shell (`mesh_voxels.ts`, `grid`
 *   cells on the longest axis); from each vertex, offset {@link AO_BIAS_CELLS} along its normal,
 *   `rays` cosine-weighted rays (a Hammersley set turned by a per-vertex seeded angle) march the
 *   grid's distance field up to `reach` × the bounds diagonal. A ray that hits a cell, or the
 *   ground plane at the bounds' lowest y (the old ground AO), occludes by `1 − t / reach`; ao is
 *   1 − the mean occlusion (1 = open). The first {@link PROBE_RAYS} rays spread over the whole
 *   hemisphere; when none of them is occluded the vertex is open and the rest are skipped.
 * - **Curvature**: from welded neighbour normals (`mesh_curvature.ts`), −1..1, convex > 0.
 * - **Wear**: `smoothstep(wearThreshold, wearThreshold + WEAR_RAMP, curvature)` × seeded value
 *   noise at {@link WEAR_NOISE_PER_M}, 0..1.
 *
 * Pure: a function of the mesh and the options only.
 *
 * @module
 */

import type { GeneratedMesh } from "./mesh_data.ts";
import { MESH_DETAIL_STRIDE } from "./mesh_data.ts";
import { vertexCurvature } from "./mesh_curvature.ts";
import { type VoxelGrid, voxelizeParts } from "./mesh_voxels.ts";
import { valueNoise3 } from "./noise.ts";

/** Options of {@link computeMeshDetail}; every field has a TUNED default. */
export interface MeshDetailOptions {
  /** Rays per vertex (TUNED 16; 24 measured no closer to a 256-ray reference). */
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
  rays: 16,
  grid: 32,
  reach: 0.35,
  wearThreshold: 0.25,
  seed: 0,
});

/** Ray origin offset along the vertex normal, in cells (clears the vertex's own shell cells). */
export const AO_BIAS_CELLS = 1.25;
/** Curvature span over which wear ramps from 0 to full. */
export const WEAR_RAMP = 0.35;
/** Wear noise frequency, cycles per meter. */
export const WEAR_NOISE_PER_M = 6;
/** Rays traced before the open probe: a vertex none of them hits is open (ao 1). */
export const PROBE_RAYS = 8;
/** Smallest march step, cells. */
const MIN_STEP_CELLS = 0.5;
/**
 * The smallest step also grows by this share of the distance travelled (a widening cone: far
 * occluders only need to be found roughly), so grazing rays take logarithmically many steps.
 */
const STEP_GROWTH = 0.2;
/** Half the diagonal of a cell: a point inside a cell is at most this far from its center. */
const HALF_CELL_DIAGONAL = Math.sqrt(3) / 2;

/**
 * Pure over its input (writes only `detail` of every part, in place): hemisphere AO by voxel ray
 * march, curvature from neighbour normals, wear from convexity × noise. The other parts of `mesh`
 * occlude each part.
 */
export function computeMeshDetail(mesh: GeneratedMesh, options: MeshDetailOptions = {}): void {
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
  const directions = hemisphereSet(rays);
  const groundCells = (min[1] - voxels.originY) / voxels.cell;
  let vertexBase = 0;
  for (const part of mesh.parts) {
    const vertexCount = part.positions.length / 3;
    const curvature = new Float32Array(vertexCount);
    vertexCurvature(part, curvature);
    const p = part.positions, n = part.normals, detail = part.detail;
    for (let v = 0; v < vertexCount; v++) {
      const ao = reachCells > 0
        ? vertexAo(
          voxels,
          directions,
          reachCells,
          groundCells,
          p[v * 3],
          p[v * 3 + 1],
          p[v * 3 + 2],
          n[v * 3],
          n[v * 3 + 1],
          n[v * 3 + 2],
          vertexAngle(seed, vertexBase + v),
        )
        : 1;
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

/** The AO of one vertex (1 = open). */
function vertexAo(
  voxels: VoxelGrid,
  directions: Float64Array,
  reachCells: number,
  groundCells: number,
  px: number,
  py: number,
  pz: number,
  nx: number,
  ny: number,
  nz: number,
  angle: number,
): number {
  const length = Math.hypot(nx, ny, nz);
  if (!(length > 1e-9)) return 1;
  nx /= length;
  ny /= length;
  nz /= length;
  // Orthonormal basis around n (Duff et al. 2017).
  const sign = nz >= 0 ? 1 : -1;
  const a = -1 / (sign + nz);
  const b = nx * ny * a;
  const tx = 1 + sign * nx * nx * a, ty = sign * b, tz = -sign * nx;
  const bx = b, by = sign + ny * ny * a, bz = -ny;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const cell = voxels.cell;
  const gx = (px - voxels.originX) / cell + nx * AO_BIAS_CELLS;
  const gy = (py - voxels.originY) / cell + ny * AO_BIAS_CELLS;
  const gz = (pz - voxels.originZ) / cell + nz * AO_BIAS_CELLS;
  const rays = directions.length / 3;
  let occlusion = 0;
  for (let r = 0; r < rays; r++) {
    const lx0 = directions[r * 3], ly0 = directions[r * 3 + 1], lz = directions[r * 3 + 2];
    const lx = lx0 * cos - ly0 * sin, ly = lx0 * sin + ly0 * cos;
    const dx = tx * lx + bx * ly + nx * lz;
    const dy = ty * lx + by * ly + ny * lz;
    const dz = tz * lx + bz * ly + nz * lz;
    let hit = marchRay(voxels, gx, gy, gz, dx, dy, dz, reachCells);
    if (dy < 0) {
      const ground = (groundCells - gy) / dy;
      if (ground >= 0 && ground < hit) hit = ground;
    }
    if (hit < reachCells) occlusion += 1 - hit / reachCells;
    // Open probe: the first rays are a spread subset; when none of them hits, the vertex is open.
    if (r === PROBE_RAYS - 1 && occlusion === 0) return 1;
  }
  return clamp01(1 - occlusion / rays);
}

/** Distance (cells) to the first occupied cell along the ray, or Infinity within `maxT`. */
function marchRay(
  voxels: VoxelGrid,
  gx: number,
  gy: number,
  gz: number,
  dx: number,
  dy: number,
  dz: number,
  maxT: number,
): number {
  const nx = voxels.nx, ny = voxels.ny, nz = voxels.nz, distance = voxels.distance;
  let t = 0;
  while (t <= maxT) {
    const x = gx + dx * t, y = gy + dy * t, z = gz + dz * t;
    if (!(x >= 0 && y >= 0 && z >= 0 && x < nx && y < ny && z < nz)) return Infinity;
    const d = distance[((z | 0) * ny + (y | 0)) * nx + (x | 0)];
    if (d === 0) return t;
    const step = d - HALF_CELL_DIAGONAL;
    const minStep = MIN_STEP_CELLS + STEP_GROWTH * t;
    t += step > minStep ? step : minStep;
  }
  return Infinity;
}

/**
 * `count` cosine-weighted unit directions around +z (x, y, z per ray): a Hammersley set, so every
 * vertex samples the same well-spread pattern (turned by its own angle).
 */
function hemisphereSet(count: number): Float64Array {
  const out = new Float64Array(count * 3);
  const stride = Math.max(1, Math.floor(count / PROBE_RAYS));
  for (let slot = 0; slot < count; slot++) {
    // Strided order: the first PROBE_RAYS slots take every stride-th ray, so they spread over the
    // whole hemisphere (the open probe of vertexAo reads only them).
    const i = strided(slot, count, stride);
    const u = (i + 0.5) / count;
    const phi = 2 * Math.PI * radicalInverse(i);
    const r = Math.sqrt(u);
    out[slot * 3] = r * Math.cos(phi);
    out[slot * 3 + 1] = r * Math.sin(phi);
    out[slot * 3 + 2] = Math.sqrt(Math.max(0, 1 - u));
  }
  return out;
}

/** The ray index of `slot` when rays are taken every `stride`-th, then the remainders in turn. */
function strided(slot: number, count: number, stride: number): number {
  const perPhase = Math.ceil(count / stride);
  let phase = 0;
  let remaining = slot;
  while (phase < stride) {
    const inPhase = Math.ceil((count - phase) / stride);
    if (remaining < inPhase) return phase + remaining * stride;
    remaining -= inPhase;
    phase++;
  }
  return Math.min(count - 1, perPhase * stride);
}

/** Van der Corput radical inverse in base 2. */
function radicalInverse(index: number): number {
  let bits = index >>> 0;
  bits = ((bits << 16) | (bits >>> 16)) >>> 0;
  bits = (((bits & 0x55555555) << 1) | ((bits & 0xaaaaaaaa) >>> 1)) >>> 0;
  bits = (((bits & 0x33333333) << 2) | ((bits & 0xcccccccc) >>> 2)) >>> 0;
  bits = (((bits & 0x0f0f0f0f) << 4) | ((bits & 0xf0f0f0f0) >>> 4)) >>> 0;
  bits = (((bits & 0x00ff00ff) << 8) | ((bits & 0xff00ff00) >>> 8)) >>> 0;
  return bits / 4294967296;
}

/** A seeded angle in [0, 2π) per vertex (decorrelates neighbouring vertices' ray patterns). */
function vertexAngle(seed: number, vertex: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(vertex, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return ((h >>> 0) / 4294967296) * 2 * Math.PI;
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
