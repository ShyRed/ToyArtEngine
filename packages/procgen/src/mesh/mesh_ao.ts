/**
 * The hemisphere AO of {@link computeMeshDetail} (M21 contract §10, PROC-34; M23 §9.1). Internal;
 * pure.
 *
 * From each vertex, offset {@link AO_BIAS_CELLS} along its normal, `rays` cosine-weighted rays
 * (points of a Sobol sequence turned by a per-vertex seeded angle) march the voxel grid's distance
 * field up to the reach. A ray that hits a cell, or the ground plane at the bounds' lowest y,
 * occludes by `1 − t / reach`; ao is 1 − the mean occlusion (1 = open). The first
 * {@link PROBE_RAYS} rays spread over the whole hemisphere; when none of them is occluded the vertex
 * is open and the rest are skipped.
 *
 * Speed (M23 §9.1): {@link AoTracer.vertexAo} takes only integers and arrays (a fractional argument
 * of a call V8 does not inline is boxed), the march is written inline, the origin cell is read once
 * per vertex instead of once per ray, and a ground hit within reach ends the march; these change no
 * value. The ray set changed (Mesh Detail version 2): M21's strided Hammersley set put the first 8
 * of its 16 rays, its open probe, in one half of the hemisphere. Every prefix of 2^k Sobol points
 * is stratified over the whole hemisphere, so a 4-ray probe and 12 rays measure a smaller mean
 * error against a converged reference (0.0197) than M21's 8 and 16 (0.0213), in less time.
 *
 * @module
 */

import { hypot3 } from "./hypot3.ts";
import type { VoxelGrid } from "./mesh_voxels.ts";

/** Ray origin offset along the vertex normal, in cells (clears the vertex's own shell cells). */
export const AO_BIAS_CELLS = 1.25;
/**
 * Rays traced before the open probe: a vertex none of them hits is open (ao 1). TUNED 4 (M23 §9.1;
 * M21: 8 of a set that covered half the hemisphere).
 */
export const PROBE_RAYS = 4;
/** Smallest march step, cells. */
const MIN_STEP_CELLS = 0.5;
/**
 * The smallest step also grows by this share of the distance travelled (a widening cone: far
 * occluders only need to be found roughly), so grazing rays take logarithmically many steps.
 */
const STEP_GROWTH = 0.2;
/** Half the diagonal of a cell: a point inside a cell is at most this far from its center. */
const HALF_CELL_DIAGONAL = Math.sqrt(3) / 2;

/** Traces the AO of the vertices of one mesh against its voxel grid. */
export class AoTracer {
  readonly #grid: VoxelGrid;
  readonly #directions: Float64Array;
  readonly #rays: number;
  readonly #reachCells: number;
  readonly #groundCells: number;
  readonly #seed: number;
  /** The ray index after which a vertex no ray has hit is open, or −1 (every ray is traced). */
  readonly #probeRay: number;

  /**
   * `reachCells` is the max ray length in cells (> 0), `groundY` the ground plane's height in
   * mesh space, `seed` turns each vertex's ray pattern. `openProbe` false traces every ray (the
   * converged reference of `mesh_detail_test.ts`).
   */
  constructor(
    grid: VoxelGrid,
    rays: number,
    reachCells: number,
    groundY: number,
    seed: number,
    openProbe = true,
  ) {
    this.#grid = grid;
    this.#directions = hemisphereSet(rays);
    this.#rays = rays;
    this.#reachCells = reachCells;
    this.#groundCells = (groundY - grid.originY) / grid.cell;
    this.#seed = seed >>> 0;
    this.#probeRay = openProbe ? PROBE_RAYS - 1 : -1;
  }

  /**
   * The AO (1 = open) of vertex `v` of a part with positions `p` and normals `n`; `vertexId`
   * counts vertices across every part of the mesh (it seeds the ray pattern's turn).
   */
  vertexAo(p: Float32Array, n: Float32Array, v: number, vertexId: number): number {
    const grid = this.#grid;
    const sizeX = grid.nx, sizeY = grid.ny, sizeZ = grid.nz, distance = grid.distance;
    const reachCells = this.#reachCells, groundCells = this.#groundCells;
    let nx = n[v * 3], ny = n[v * 3 + 1], nz = n[v * 3 + 2];
    const length = hypot3(nx, ny, nz);
    if (!(length > 1e-9)) return 1;
    nx /= length;
    ny /= length;
    nz /= length;
    const cell = grid.cell;
    const gx = (p[v * 3] - grid.originX) / cell + nx * AO_BIAS_CELLS;
    const gy = (p[v * 3 + 1] - grid.originY) / cell + ny * AO_BIAS_CELLS;
    const gz = (p[v * 3 + 2] - grid.originZ) / cell + nz * AO_BIAS_CELLS;
    // Every ray starts in the origin cell: read it once. Outside the grid a ray sees only the
    // ground; in an occupied cell every ray hits at t = 0 and occludes by exactly 1.
    const inside = gx >= 0 && gy >= 0 && gz >= 0 && gx < sizeX && gy < sizeY && gz < sizeZ;
    const originDistance = inside
      ? distance[((gz | 0) * sizeY + (gy | 0)) * sizeX + (gx | 0)]
      : Infinity;
    if (originDistance === 0) return 0;
    const originStep = originDistance - HALF_CELL_DIAGONAL;
    const firstT = originStep > MIN_STEP_CELLS ? originStep : MIN_STEP_CELLS;
    // Orthonormal basis around n (Duff et al. 2017).
    const sign = nz >= 0 ? 1 : -1;
    const a = -1 / (sign + nz);
    const b = nx * ny * a;
    const tx = 1 + sign * nx * nx * a, ty = sign * b, tz = -sign * nx;
    const bx = b, by = sign + ny * ny * a, bz = -ny;
    const angle = vertexAngle(this.#seed, vertexId);
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const directions = this.#directions, rays = this.#rays, probeRay = this.#probeRay;
    let occlusion = 0;
    for (let r = 0; r < rays; r++) {
      const lx0 = directions[r * 3], ly0 = directions[r * 3 + 1], lz = directions[r * 3 + 2];
      const lx = lx0 * cos - ly0 * sin, ly = lx0 * sin + ly0 * cos;
      const dx = tx * lx + bx * ly + nx * lz;
      const dy = ty * lx + by * ly + ny * lz;
      const dz = tz * lx + bz * ly + nz * lz;
      // A ground hit within reach ends the march there: a cell beyond it cannot be nearer.
      let hit = Infinity;
      let limit = reachCells;
      if (dy < 0) {
        const ground = (groundCells - gy) / dy;
        if (ground >= 0 && ground < reachCells) limit = hit = ground;
      }
      // March the distance field from the first step (inline: see the module doc).
      let t = inside ? firstT : Infinity;
      while (t <= limit) {
        const x = gx + dx * t, y = gy + dy * t, z = gz + dz * t;
        if (!(x >= 0 && y >= 0 && z >= 0 && x < sizeX && y < sizeY && z < sizeZ)) break;
        const d = distance[((z | 0) * sizeY + (y | 0)) * sizeX + (x | 0)];
        if (d === 0) {
          hit = t;
          break;
        }
        const step = d - HALF_CELL_DIAGONAL;
        const minStep = MIN_STEP_CELLS + STEP_GROWTH * t;
        t += step > minStep ? step : minStep;
      }
      if (hit < reachCells) occlusion += 1 - hit / reachCells;
      // Open probe: the first rays are a spread subset; when none of them hits, the vertex is open.
      if (r === probeRay && occlusion === 0) return 1;
    }
    const ao = 1 - occlusion / rays;
    return ao < 0 ? 0 : ao > 1 ? 1 : ao;
  }
}

/**
 * `count` cosine-weighted unit directions around +z (x, y, z per ray): the first `count` points of
 * the two-dimensional Sobol sequence (van der Corput for the radius, {@link sobolSecond} for the
 * angle), centred in their cells. Every prefix of 2^k points is stratified in both, so the open
 * probe's first {@link PROBE_RAYS} rays cover the whole hemisphere; every vertex samples the same
 * pattern, turned by its own angle.
 */
function hemisphereSet(count: number): Float64Array {
  const out = new Float64Array(count * 3);
  let cells = 1;
  while (cells < count) cells *= 2;
  const centre = 0.5 / cells;
  for (let i = 0; i < count; i++) {
    const u = radicalInverse(i) + centre;
    const phi = 2 * Math.PI * (sobolSecond(i) + centre);
    const r = Math.sqrt(u);
    out[i * 3] = r * Math.cos(phi);
    out[i * 3 + 1] = r * Math.sin(phi);
    out[i * 3 + 2] = Math.sqrt(Math.max(0, 1 - u));
  }
  return out;
}

/**
 * The second dimension of the Sobol sequence (direction numbers of the polynomial x + 1), in
 * [0, 1): with van der Corput as the first, its prefixes of 2^k points form (0, k, 2)-nets.
 */
function sobolSecond(index: number): number {
  let result = 0;
  let direction = 0x80000000;
  for (let bits = index >>> 0; bits !== 0; bits >>>= 1) {
    if ((bits & 1) !== 0) result ^= direction;
    direction ^= direction >>> 1;
  }
  return (result >>> 0) / 4294967296;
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
