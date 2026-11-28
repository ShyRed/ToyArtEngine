/**
 * Paper Cutout geometry as plain arrays (REN-14, M03 contract §9.1). Pure and three-free, so tests
 * check it without a GPU; `cutout_geometry.ts` wraps it in a `BufferGeometry`.
 *
 * A card is the outline extruded by its edge thickness, centered on z = 0:
 *
 * - **Front and back caps** (group 0, the `cutoutFront` material): the outline as the outer ring
 *   (`edgeBand` = 1), an inset ring 3 mm inside it (miter offset, clamped; `edgeBand` = 0), the band
 *   between them, and the inner area triangulated by the given function (three's
 *   `ShapeUtils.triangulateShape` in the browser).
 * - **Side walls** (group 1, the `cutoutEdge` material): one flat quad per outline edge
 *   (`edgeBand` = 1).
 *
 * Every vertex also carries `outlineNormal` (the face normals sharing its position, summed and
 * normalized, for the hull outline; §7.1) and `cutoutPattern` (the pattern weights dots, stripes,
 * swirls, constant per card), so every cutout geometry has the same attribute set (§6.1).
 *
 * @module
 */

import type { Vec2 } from "@toyart/core";

/** Pattern weights (dots, stripes, swirls) per `paperCutout.pattern`. */
export const CUTOUT_PATTERN_WEIGHTS: Readonly<
  Record<"none" | "dots" | "stripes" | "swirls", readonly [number, number, number]>
> = {
  none: [0, 0, 0],
  dots: [1, 0, 0],
  stripes: [0, 1, 0],
  swirls: [0, 0, 1],
};

/** Index triples into the contour it receives (the contour may be mutated). */
export type Triangulate = (contour: Vec2[]) => number[][];

/** The arrays of one cutout geometry. */
export interface CutoutGeometryData {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly outlineNormals: Float32Array;
  readonly edgeBand: Float32Array;
  readonly pattern: Float32Array;
  readonly indices: number[];
  /** Indices [0, capIndexCount) are the caps (group 0); the rest are the side walls (group 1). */
  readonly capIndexCount: number;
}

/** Longest miter offset, as a multiple of the inset distance (sharp star tips). */
const MAX_MITER = 4;
/** The inset never exceeds this fraction of the outline's smaller extent. */
const MAX_INSET_FRACTION = 0.25;

/**
 * Builds a card from a counter-clockwise simple `outline` (meters, pivot bottom-center),
 * `thickness` meters deep, with an edge band `inset` meters wide.
 */
export function buildCutoutGeometryData(
  outline: readonly Readonly<Vec2>[],
  thickness: number,
  inset: number,
  pattern: readonly [number, number, number],
  triangulate: Triangulate,
): CutoutGeometryData {
  const n = outline.length;
  const inner = insetRing(outline, Math.min(inset, MAX_INSET_FRACTION * smallerExtent(outline)));
  const half = thickness / 2;
  const builder = new VertexBuilder(pattern);

  // Caps: outer ring [0, n), inner ring [n, 2n) per side.
  const capBase: number[] = [];
  for (const side of [1, -1]) {
    capBase.push(builder.count);
    for (const point of outline) builder.add(point.x, point.y, side * half, 0, 0, side, 1);
    for (const point of inner) builder.add(point.x, point.y, side * half, 0, 0, side, 0);
  }
  const innerTriangles = orientedTriangles(inner, triangulate);
  for (let s = 0; s < 2; s++) {
    const base = capBase[s];
    const front = s === 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      builder.quad(base + i, base + j, base + n + j, base + n + i, front);
    }
    for (const [a, b, c] of innerTriangles) {
      builder.triangle(base + n + a, base + n + b, base + n + c, front);
    }
  }
  const capIndexCount = builder.indices.length;

  // Side walls: flat quads facing out of each edge (outward normal of a CCW edge: (dy, -dx)).
  for (let i = 0; i < n; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % n];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = (b.y - a.y) / length;
    const ny = -(b.x - a.x) / length;
    const start = builder.count;
    builder.add(a.x, a.y, half, nx, ny, 0, 1);
    builder.add(b.x, b.y, half, nx, ny, 0, 1);
    builder.add(b.x, b.y, -half, nx, ny, 0, 1);
    builder.add(a.x, a.y, -half, nx, ny, 0, 1);
    builder.quad(start, start + 3, start + 2, start + 1, true);
  }
  return builder.finish(capIndexCount);
}

/**
 * The ring `distance` inside a CCW polygon: each vertex moves along the bisector of its two edges'
 * inward normals by `distance / cos(half angle)`, at most {@link MAX_MITER} × distance.
 */
export function insetRing(outline: readonly Readonly<Vec2>[], distance: number): Vec2[] {
  const n = outline.length;
  const ring: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const previous = outline[(i - 1 + n) % n];
    const current = outline[i];
    const next = outline[(i + 1) % n];
    const [ax, ay] = inwardNormal(previous, current);
    const [bx, by] = inwardNormal(current, next);
    let mx = ax + bx;
    let my = ay + by;
    const length = Math.hypot(mx, my);
    if (length < 1e-9) {
      mx = ax;
      my = ay;
    } else {
      mx /= length;
      my /= length;
    }
    const cosine = Math.max(mx * ax + my * ay, 1 / MAX_MITER);
    const offset = distance / cosine;
    ring.push({ x: current.x + mx * offset, y: current.y + my * offset });
  }
  return ring;
}

/** Unit normal pointing into a CCW polygon from edge a→b (its left side). */
function inwardNormal(a: Readonly<Vec2>, b: Readonly<Vec2>): [number, number] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  return [-dy / length, dx / length];
}

function smallerExtent(outline: readonly Readonly<Vec2>[]): number {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of outline) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  return Math.min(maxX - minX, maxY - minY);
}

/** Triangles of a CCW ring, each turned counter-clockwise (triangulators differ in winding). */
function orientedTriangles(ring: readonly Readonly<Vec2>[], triangulate: Triangulate): number[][] {
  const triangles = triangulate(ring.map((p) => ({ x: p.x, y: p.y })));
  return triangles.map(([a, b, c]) => {
    const area = (ring[b].x - ring[a].x) * (ring[c].y - ring[a].y) -
      (ring[c].x - ring[a].x) * (ring[b].y - ring[a].y);
    return area >= 0 ? [a, b, c] : [a, c, b];
  });
}

/** Collects vertices and indices; computes outline normals by position at the end. */
class VertexBuilder {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly edgeBand: number[] = [];
  readonly indices: number[] = [];
  readonly #pattern: readonly [number, number, number];

  constructor(pattern: readonly [number, number, number]) {
    this.#pattern = pattern;
  }

  get count(): number {
    return this.edgeBand.length;
  }

  add(x: number, y: number, z: number, nx: number, ny: number, nz: number, band: number): void {
    this.positions.push(x, y, z);
    this.normals.push(nx, ny, nz);
    this.edgeBand.push(band);
  }

  /** A CCW triangle as seen from its face normal; `front` false flips it (back cap). */
  triangle(a: number, b: number, c: number, front: boolean): void {
    if (front) this.indices.push(a, b, c);
    else this.indices.push(a, c, b);
  }

  quad(a: number, b: number, c: number, d: number, front: boolean): void {
    this.triangle(a, b, c, front);
    this.triangle(a, c, d, front);
  }

  finish(capIndexCount: number): CutoutGeometryData {
    const count = this.count;
    const pattern = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) pattern.set(this.#pattern, i * 3);
    return {
      positions: new Float32Array(this.positions),
      normals: new Float32Array(this.normals),
      outlineNormals: this.#outlineNormals(),
      edgeBand: new Float32Array(this.edgeBand),
      pattern,
      indices: this.indices,
      capIndexCount,
    };
  }

  /** Sum of the distinct face normals at each position, normalized (smooth hull, no cracks). */
  #outlineNormals(): Float32Array {
    const sums = new Map<string, number[]>();
    const keys: string[] = [];
    for (let i = 0; i < this.count; i++) {
      const key = `${this.positions[i * 3].toFixed(6)},${this.positions[i * 3 + 1].toFixed(6)},${
        this.positions[i * 3 + 2].toFixed(6)
      }`;
      keys.push(key);
      const normal = this.normals.slice(i * 3, i * 3 + 3);
      const entry = sums.get(key) ?? [];
      const seen = entry.some((_, k) =>
        k % 3 === 0 && entry[k] === normal[0] && entry[k + 1] === normal[1] &&
        entry[k + 2] === normal[2]
      );
      if (!seen) entry.push(...normal);
      sums.set(key, entry);
    }
    const out = new Float32Array(this.count * 3);
    for (let i = 0; i < this.count; i++) {
      const entry = sums.get(keys[i]) ?? [];
      let x = 0;
      let y = 0;
      let z = 0;
      for (let k = 0; k < entry.length; k += 3) {
        x += entry[k];
        y += entry[k + 1];
        z += entry[k + 2];
      }
      const length = Math.hypot(x, y, z) || 1;
      out[i * 3] = x / length;
      out[i * 3 + 1] = y / length;
      out[i * 3 + 2] = z / length;
    }
    return out;
  }
}
