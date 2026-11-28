/**
 * Paper Cutout geometry (REN-14, §9.1): the inset ring and `edgeBand`, side walls, the fixed
 * attribute set, caching, and the TAE2010 fallbacks. The three.js parts run against the real
 * `three/webgpu` module (geometry only, no renderer).
 *
 * @module
 */

import {
  assert,
  assertAlmostEquals,
  assertEquals,
  assertNotStrictEquals,
  assertStrictEquals,
} from "@std/assert";
import type { Vec2 } from "@toyart/core";
import { CUTOUT_EDGE_BAND_M } from "../../cutouts/cutout_params.ts";
import type { ThreeModule } from "../three_types.ts";
import { withExtras } from "../particles/three_extras.ts";
import { CutoutGeometryCache } from "./cutout_geometry.ts";
import { buildCutoutGeometryData, insetRing, type Triangulate } from "./cutout_geometry_data.ts";

const three = (await import("three/webgpu")) as unknown as ThreeModule;
const triangulate: Triangulate = (contour) =>
  withExtras(three).ShapeUtils.triangulateShape(
    contour.map((p) => new three.Vector2(p.x, p.y)),
    [],
  );

const square: Vec2[] = [{ x: -1, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 2 }, { x: -1, y: 2 }];

function vertex(array: Float32Array, index: number): [number, number, number] {
  return [array[index * 3], array[index * 3 + 1], array[index * 3 + 2]];
}

/** Face normal of triangle t (index triples) from the positions. */
function faceNormal(
  positions: Float32Array,
  indices: number[],
  t: number,
): [number, number, number] {
  const [a, b, c] = [indices[t * 3], indices[t * 3 + 1], indices[t * 3 + 2]].map((i) =>
    vertex(positions, i)
  );
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
}

Deno.test("inset ring: 3 mm inside every edge of a square, miters at the corners", () => {
  const inner = insetRing(square, CUTOUT_EDGE_BAND_M);
  const d = CUTOUT_EDGE_BAND_M;
  const expected = [[-1 + d, d], [1 - d, d], [1 - d, 2 - d], [-1 + d, 2 - d]];
  inner.forEach((point, i) => {
    assertAlmostEquals(point.x, expected[i][0], 1e-12);
    assertAlmostEquals(point.y, expected[i][1], 1e-12);
  });
});

Deno.test("caps: outer ring edgeBand 1, inset ring edgeBand 0, at ±thickness/2, facing ±Z", () => {
  const data = buildCutoutGeometryData(square, 0.03, CUTOUT_EDGE_BAND_M, [0, 1, 0], triangulate);
  const n = square.length;
  // front: outer [0, n), inner [n, 2n); back: outer [2n, 3n), inner [3n, 4n); sides: 4 per edge.
  assertEquals(data.edgeBand.length, 4 * n + 4 * n);
  for (let i = 0; i < n; i++) {
    assertEquals(data.edgeBand[i], 1);
    assertEquals(data.edgeBand[n + i], 0);
    assertEquals(data.edgeBand[2 * n + i], 1);
    assertEquals(data.edgeBand[3 * n + i], 0);
    assertAlmostEquals(vertex(data.positions, i)[2], 0.015, 1e-7);
    assertAlmostEquals(vertex(data.positions, 2 * n + i)[2], -0.015, 1e-7);
    assertEquals(vertex(data.normals, i), [0, 0, 1]);
    assertEquals(vertex(data.normals, 2 * n + i), [0, 0, -1]);
  }
  // Every cap triangle winds toward its normal (front +Z, back -Z), none degenerate.
  for (let t = 0; t < data.capIndexCount / 3; t++) {
    const normal = faceNormal(data.positions, data.indices, t);
    const z = vertex(data.positions, data.indices[t * 3])[2];
    assert(Math.sign(normal[2]) === Math.sign(z) && Math.abs(normal[2]) > 0, `cap triangle ${t}`);
  }
  // Caps: band (2 triangles per edge) + inner area (n - 2 triangles), twice.
  assertEquals(data.capIndexCount, 2 * 3 * (2 * n + (n - 2)));
  // Pattern weights are constant per card.
  for (let i = 0; i < data.edgeBand.length; i++) assertEquals(vertex(data.pattern, i), [0, 1, 0]);
});

Deno.test("side walls: one outward-facing quad per edge, edgeBand 1, full thickness", () => {
  const data = buildCutoutGeometryData(square, 0.05, CUTOUT_EDGE_BAND_M, [0, 0, 0], triangulate);
  const sideTriangles = (data.indices.length - data.capIndexCount) / 3;
  assertEquals(sideTriangles, 2 * square.length);
  for (let t = data.capIndexCount / 3; t < data.indices.length / 3; t++) {
    const normal = faceNormal(data.positions, data.indices, t);
    const a = vertex(data.positions, data.indices[t * 3]);
    // Outward: the normal points away from the card center (0, 1).
    const outward = normal[0] * a[0] + normal[1] * (a[1] - 1);
    assert(outward > 0, `side triangle ${t} faces out`);
    assertAlmostEquals(normal[2], 0, 1e-9);
  }
  const firstSide = 4 * square.length;
  for (let i = firstSide; i < data.edgeBand.length; i++) assertEquals(data.edgeBand[i], 1);
  // Bottom edge: normal -Y.
  assertEquals(vertex(data.normals, firstSide), [0, -1, 0]);
});

Deno.test("outlineNormal: smoothed across the rim (front + side), front-only inside", () => {
  const data = buildCutoutGeometryData(square, 0.03, CUTOUT_EDGE_BAND_M, [0, 0, 0], triangulate);
  // Front outer corner (-1, 0): front (0,0,1) + bottom side (0,-1,0) + left side (-1,0,0).
  const corner = vertex(data.outlineNormals, 0);
  const s = 1 / Math.sqrt(3);
  assertAlmostEquals(corner[0], -s, 1e-6);
  assertAlmostEquals(corner[1], -s, 1e-6);
  assertAlmostEquals(corner[2], s, 1e-6);
  assertEquals(vertex(data.outlineNormals, square.length), [0, 0, 1]); // inset ring
  // The side wall vertex at the same position shares the smoothed normal (no crack).
  assertEquals(vertex(data.outlineNormals, 4 * square.length), corner);
});

Deno.test("CutoutGeometryCache: fixed attribute set, two groups, shared and reference counted", () => {
  const cache = new CutoutGeometryCache(withExtras(three));
  const a = cache.acquire(square, 0.03, "dots");
  const b = cache.acquire(square.map((p) => ({ ...p })), 0.03, "dots");
  assertStrictEquals(a, b);
  assertEquals(cache.size, 1);
  const other = cache.acquire(square, 0.03, "none");
  assertNotStrictEquals(a, other);
  for (const name of ["position", "normal", "outlineNormal", "edgeBand", "cutoutPattern"]) {
    assert(a.getAttribute(name) !== undefined, name);
  }
  const groups = (a as unknown as { groups: { materialIndex: number }[] }).groups;
  assertEquals(groups.map((g) => g.materialIndex), [0, 1]);
  cache.release(a);
  assertEquals(cache.size, 2, "still referenced once");
  cache.release(b);
  assertEquals(cache.size, 1, "disposed at zero references");
  cache.dispose();
  assertEquals(cache.size, 0);
});
