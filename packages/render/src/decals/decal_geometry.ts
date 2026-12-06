/**
 * Decal geometry (M16 contract §16, REN-16): the decal-geometry method of three.js's
 * `DecalGeometry`, three-free. Every triangle of a target mesh is brought into the decal's box
 * space, clipped against the six faces of the box (Sutherland–Hodgman), and kept as a fan of
 * triangles whose UVs are the box-space x and z. The result conforms to the surfaces inside the
 * box and is built once per decal (it allocates; per-Frame code never calls it).
 *
 * Box space: the decal Entity's transform. Local +Y is the surface normal (the decal projects
 * along −Y, into the surface), x and z span the texture: `u = x / size.x + 0.5`,
 * `v = z / size.z + 0.5` (the texture's top edge toward −Z with three's `flipY` false).
 * Triangles facing away from the projector (box-space face normal y below
 * {@link DECAL_MIN_FACING}) are skipped, so a splat on a floor never shows on the slab's underside.
 *
 * Loaded only with the lazy decal renderer (`decal_renderer.ts`).
 *
 * @module
 */

import type { Quat, Vec3 } from "@toyart/core";

/** Box-space face-normal y below which a triangle is skipped (TUNED: about 87° from the normal). */
export const DECAL_MIN_FACING = 0.05;

/** Most triangles one decal keeps (TUNED); a box over dense geometry stops adding there. */
export const DECAL_MAX_TRIANGLES = 4096;

/** The decal's box in render space (World Position minus the Floating Origin). */
export interface DecalProjector {
  /** Box centre in render space. */
  readonly center: Readonly<Vec3>;
  /** Box rotation (box space to render space). */
  readonly rotation: Readonly<Quat>;
  /** Box size in metres (x, y = depth along the normal, z). */
  readonly size: Readonly<Vec3>;
}

/** A vertex attribute as three's `BufferAttribute` reads it. */
export interface DecalAttribute {
  readonly count: number;
  getX(index: number): number;
  getY(index: number): number;
  getZ(index: number): number;
}

/** One target mesh: its geometry plus the local-to-render matrix (three's `matrixWorld`). */
export interface DecalSource {
  readonly position: DecalAttribute;
  /** Vertex normals in local space; null: flat face normals. */
  readonly normal: DecalAttribute | null;
  /** Triangle indices; null: every three vertices form a triangle. */
  readonly index: { readonly count: number; getX(index: number): number } | null;
  /** Column-major 4 × 4 local-to-render matrix. */
  readonly matrix: ArrayLike<number>;
}

/** The built decal mesh in box space (non-indexed triangles). */
export interface DecalGeometryData {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly vertexCount: number;
}

/** Floats per clipped vertex: position (3) and normal (3). */
const STRIDE = 6;
/** A triangle clipped by six planes has at most nine vertices. */
const MAX_POLYGON = 9;

/** Scratch state of one build (reused across the sources of a build). */
class Builder {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly uvs: number[] = [];
  triangles = 0;
  readonly a = new Float64Array(MAX_POLYGON * STRIDE);
  readonly b = new Float64Array(MAX_POLYGON * STRIDE);
}

/**
 * Builds the decal mesh of `projector` against `sources` (see the module doc). Returns an empty
 * result when no surface lies inside the box.
 */
export function buildDecalGeometry(
  projector: DecalProjector,
  sources: readonly DecalSource[],
): DecalGeometryData {
  const builder = new Builder();
  const toBox = boxRotation(projector.rotation);
  for (const source of sources) {
    if (builder.triangles >= DECAL_MAX_TRIANGLES) break;
    addSource(builder, source, projector, toBox);
  }
  return {
    positions: new Float32Array(builder.positions),
    normals: new Float32Array(builder.normals),
    uvs: new Float32Array(builder.uvs),
    vertexCount: builder.positions.length / 3,
  };
}

/** The 3 × 3 row-major rotation from render space into box space (the conjugate of `q`). */
function boxRotation(q: Readonly<Quat>): Float64Array {
  const { x, y, z, w } = q;
  // Rotation matrix of q, transposed (= the matrix of its conjugate for a unit quaternion).
  return new Float64Array([
    1 - 2 * (y * y + z * z),
    2 * (x * y + w * z),
    2 * (x * z - w * y),
    2 * (x * y - w * z),
    1 - 2 * (x * x + z * z),
    2 * (y * z + w * x),
    2 * (x * z + w * y),
    2 * (y * z - w * x),
    1 - 2 * (x * x + y * y),
  ]);
}

/** The inverse transpose of the matrix's upper 3 × 3 (row-major), for normals under any scale. */
function normalMatrix(m: ArrayLike<number>): Float64Array {
  // Column-major upper 3 × 3: a = m[0], b = m[4], c = m[8] (row 0) ...
  const a = m[0], b = m[4], c = m[8];
  const d = m[1], e = m[5], f = m[9];
  const g = m[2], h = m[6], i = m[10];
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g;
  const det = a * A + b * B + c * C;
  const s = det === 0 ? 0 : 1 / det;
  // inverse^T = cofactor matrix / det.
  return new Float64Array([
    A * s,
    B * s,
    C * s,
    (c * h - b * i) * s,
    (a * i - c * g) * s,
    (b * g - a * h) * s,
    (b * f - c * e) * s,
    (c * d - a * f) * s,
    (a * e - b * d) * s,
  ]);
}

function addSource(
  builder: Builder,
  source: DecalSource,
  projector: DecalProjector,
  toBox: Float64Array,
): void {
  const m = source.matrix;
  const n = normalMatrix(m);
  const size = projector.size;
  const hx = size.x / 2, hy = size.y / 2, hz = size.z / 2;
  const triangleCount = Math.floor((source.index?.count ?? source.position.count) / 3);
  const polygon = builder.a;
  for (let t = 0; t < triangleCount; t++) {
    if (builder.triangles >= DECAL_MAX_TRIANGLES) return;
    for (let corner = 0; corner < 3; corner++) {
      const vertex = source.index === null ? t * 3 + corner : source.index.getX(t * 3 + corner);
      writeBoxVertex(polygon, corner * STRIDE, source, vertex, m, n, toBox, projector.center);
    }
    if (outsideOneSlab(polygon, hx, hy, hz)) continue;
    if (faceNormalY(polygon) < DECAL_MIN_FACING) continue;
    const count = clipToBox(builder, 3, hx, hy, hz);
    if (count >= 3) emitFan(builder, count, projector.size);
  }
}

/** Writes vertex `vertex` of `source` into `out` at `offset`: box-space position and normal. */
function writeBoxVertex(
  out: Float64Array,
  offset: number,
  source: DecalSource,
  vertex: number,
  m: ArrayLike<number>,
  n: Float64Array,
  r: Float64Array,
  center: Readonly<Vec3>,
): void {
  const lx = source.position.getX(vertex);
  const ly = source.position.getY(vertex);
  const lz = source.position.getZ(vertex);
  // Render space, relative to the box centre.
  const px = m[0] * lx + m[4] * ly + m[8] * lz + m[12] - center.x;
  const py = m[1] * lx + m[5] * ly + m[9] * lz + m[13] - center.y;
  const pz = m[2] * lx + m[6] * ly + m[10] * lz + m[14] - center.z;
  out[offset] = r[0] * px + r[1] * py + r[2] * pz;
  out[offset + 1] = r[3] * px + r[4] * py + r[5] * pz;
  out[offset + 2] = r[6] * px + r[7] * py + r[8] * pz;
  if (source.normal === null) {
    out[offset + 3] = Number.NaN; // flat: filled from the face normal by the caller's fan
    return;
  }
  const nx0 = source.normal.getX(vertex);
  const ny0 = source.normal.getY(vertex);
  const nz0 = source.normal.getZ(vertex);
  const nx = n[0] * nx0 + n[1] * ny0 + n[2] * nz0;
  const ny = n[3] * nx0 + n[4] * ny0 + n[5] * nz0;
  const nz = n[6] * nx0 + n[7] * ny0 + n[8] * nz0;
  const bx = r[0] * nx + r[1] * ny + r[2] * nz;
  const by = r[3] * nx + r[4] * ny + r[5] * nz;
  const bz = r[6] * nx + r[7] * ny + r[8] * nz;
  const length = Math.hypot(bx, by, bz) || 1;
  out[offset + 3] = bx / length;
  out[offset + 4] = by / length;
  out[offset + 5] = bz / length;
}

/** True when all three vertices lie beyond the same face of the box (quick reject). */
function outsideOneSlab(p: Float64Array, hx: number, hy: number, hz: number): boolean {
  for (let axis = 0; axis < 3; axis++) {
    const limit = axis === 0 ? hx : axis === 1 ? hy : hz;
    const a = p[axis], b = p[STRIDE + axis], c = p[2 * STRIDE + axis];
    if (a > limit && b > limit && c > limit) return true;
    if (a < -limit && b < -limit && c < -limit) return true;
  }
  return false;
}

/** The y of the triangle's unit face normal in box space (winding: counter-clockwise front). */
function faceNormalY(p: Float64Array): number {
  const ux = p[STRIDE] - p[0], uy = p[STRIDE + 1] - p[1], uz = p[STRIDE + 2] - p[2];
  const vx = p[2 * STRIDE] - p[0], vy = p[2 * STRIDE + 1] - p[1], vz = p[2 * STRIDE + 2] - p[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const length = Math.hypot(nx, ny, nz);
  if (length === 0) return -1; // degenerate
  const y = ny / length;
  if (Number.isNaN(p[3])) {
    // Flat shading: every corner gets the face normal.
    for (let corner = 0; corner < 3; corner++) {
      p[corner * STRIDE + 3] = nx / length;
      p[corner * STRIDE + 4] = y;
      p[corner * STRIDE + 5] = nz / length;
    }
  }
  return y;
}

/**
 * Clips the polygon in `builder.a` (`count` vertices) against the six box planes; the result is
 * back in `builder.a`. Returns the new vertex count.
 */
function clipToBox(builder: Builder, count: number, hx: number, hy: number, hz: number): number {
  let input = builder.a;
  let output = builder.b;
  let n = count;
  for (let plane = 0; plane < 6 && n >= 3; plane++) {
    const axis = plane >> 1;
    const sign = (plane & 1) === 0 ? 1 : -1;
    n = clipPlane(input, n, output, axis, sign, axis === 0 ? hx : axis === 1 ? hy : hz);
    const swap = input;
    input = output;
    output = swap;
  }
  if (input !== builder.a) builder.a.set(input.subarray(0, n * STRIDE));
  return n;
}

/** Keeps the part of the polygon where `sign · v[axis] ≤ limit`. */
function clipPlane(
  input: Float64Array,
  count: number,
  output: Float64Array,
  axis: number,
  sign: number,
  limit: number,
): number {
  let written = 0;
  for (let i = 0; i < count; i++) {
    const current = i * STRIDE;
    const next = ((i + 1) % count) * STRIDE;
    const dc = sign * input[current + axis] - limit;
    const dn = sign * input[next + axis] - limit;
    if (dc <= 0) {
      copyVertex(input, current, output, written * STRIDE);
      written++;
    }
    if ((dc <= 0) !== (dn <= 0) && written < MAX_POLYGON) {
      const t = dc / (dc - dn);
      const out = written * STRIDE;
      for (let k = 0; k < STRIDE; k++) {
        output[out + k] = input[current + k] + (input[next + k] - input[current + k]) * t;
      }
      written++;
    }
  }
  return written;
}

function copyVertex(from: Float64Array, at: number, to: Float64Array, offset: number): void {
  for (let k = 0; k < STRIDE; k++) to[offset + k] = from[at + k];
}

/** Adds the clipped polygon in `builder.a` as a triangle fan. */
function emitFan(builder: Builder, count: number, size: Readonly<Vec3>): void {
  const p = builder.a;
  for (let i = 1; i + 1 < count; i++) {
    if (builder.triangles >= DECAL_MAX_TRIANGLES) return;
    for (let corner = 0; corner < 3; corner++) {
      const o = (corner === 0 ? 0 : i + corner - 1) * STRIDE;
      builder.positions.push(p[o], p[o + 1], p[o + 2]);
      builder.normals.push(p[o + 3], p[o + 4], p[o + 5]);
      builder.uvs.push(p[o] / size.x + 0.5, p[o + 2] / size.z + 0.5);
    }
    builder.triangles++;
  }
}
