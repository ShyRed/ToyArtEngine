/**
 * Decal geometry (M16 contract §16): the box clips a ground plane to its own footprint with UVs
 * across it, follows a step in the surface, skips faces turned away from it, honours the target's
 * matrix (scale, translation) and the box rotation.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { type Quat, quat } from "@toyart/core";
import { buildDecalGeometry, type DecalGeometryData, type DecalSource } from "./decal_geometry.ts";

/** An attribute over a flat number list. */
function attribute(values: readonly number[]) {
  return {
    count: values.length / 3,
    getX: (i: number) => values[i * 3],
    getY: (i: number) => values[i * 3 + 1],
    getZ: (i: number) => values[i * 3 + 2],
  };
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** A square of half-size `h` at height `y`, facing up (counter-clockwise seen from +Y). */
function plane(h: number, y: number, matrix: readonly number[] = IDENTITY, up = true): DecalSource {
  const a = [-h, y, -h], b = [-h, y, h], c = [h, y, h], d = [h, y, -h];
  const triangles = up ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
  return { position: attribute(triangles.flat()), normal: null, index: null, matrix };
}

/** Sum of the triangle areas projected onto the xz plane. */
function areaXZ(data: DecalGeometryData): number {
  let area = 0;
  const p = data.positions;
  for (let i = 0; i < data.vertexCount; i += 3) {
    const ux = p[(i + 1) * 3] - p[i * 3], uz = p[(i + 1) * 3 + 2] - p[i * 3 + 2];
    const vx = p[(i + 2) * 3] - p[i * 3], vz = p[(i + 2) * 3 + 2] - p[i * 3 + 2];
    area += Math.abs(ux * vz - uz * vx) / 2;
  }
  return area;
}

const UP: Quat = quat.identity();

Deno.test("a ground plane is clipped to the box footprint, UVs 0–1, normals up", () => {
  const data = buildDecalGeometry(
    { center: { x: 2, y: 0, z: 3 }, rotation: UP, size: { x: 1, y: 0.5, z: 2 } },
    [plane(10, 0)],
  );
  assert(data.vertexCount >= 6 && data.vertexCount % 3 === 0);
  assertAlmostEquals(areaXZ(data), 2, 1e-9);
  for (let i = 0; i < data.vertexCount; i++) {
    const [x, y, z] = data.positions.subarray(i * 3, i * 3 + 3);
    assert(Math.abs(x) <= 0.5 + 1e-9 && Math.abs(z) <= 1 + 1e-9, `inside the box: ${x}, ${z}`);
    assertAlmostEquals(y, 0, 1e-9);
    const [u, v] = data.uvs.subarray(i * 2, i * 2 + 2);
    assertAlmostEquals(u, x + 0.5, 1e-6);
    assertAlmostEquals(v, z / 2 + 0.5, 1e-6);
    assertEquals([...data.normals.subarray(i * 3, i * 3 + 3)], [0, 1, 0]);
  }
});

Deno.test("only surfaces inside the box depth count; a plane facing away is skipped", () => {
  const box = { center: { x: 0, y: 0, z: 0 }, rotation: UP, size: { x: 1, y: 0.5, z: 1 } };
  assertEquals(buildDecalGeometry(box, [plane(5, 0.3)]).vertexCount, 0, "above the box");
  assertEquals(buildDecalGeometry(box, [plane(5, -0.3)]).vertexCount, 0, "below the box");
  assertEquals(buildDecalGeometry(box, [plane(5, 0, IDENTITY, false)]).vertexCount, 0, "underside");
  const step = buildDecalGeometry(box, [plane(5, 0.1), plane(5, -0.1)]);
  assertAlmostEquals(areaXZ(step), 2, 1e-9, "both layers inside the depth");
});

Deno.test("the target's matrix (scale and translation) and vertex normals are applied", () => {
  // A unit plane at y = 0 scaled ×4 in x and z and lifted to y = 1.
  const matrix = [4, 0, 0, 0, 0, 1, 0, 0, 0, 0, 4, 0, 0, 1, 0, 1];
  const source: DecalSource = {
    ...plane(0.5, 0, matrix),
    normal: attribute(new Array(6).fill([0, 1, 0]).flat()),
  };
  const data = buildDecalGeometry(
    { center: { x: 1, y: 1.1, z: -1 }, rotation: UP, size: { x: 1, y: 0.5, z: 1 } },
    [source],
  );
  assertAlmostEquals(areaXZ(data), 1, 1e-9);
  assertAlmostEquals(data.positions[1], -0.1, 1e-6, "box space: 0.1 m below the centre");
  assertAlmostEquals(data.normals[1], 1, 1e-9);
});

Deno.test("a rotated box projects onto a wall", () => {
  // −90° about Z turns the box's +Y (the normal) onto +X.
  const rotation = quat.fromAxisAngle(quat.identity(), { x: 0, y: 0, z: 1 }, -Math.PI / 2);
  // A wall facing +X at x = 0 (counter-clockwise seen from +X).
  const wall: DecalSource = {
    position: attribute([0, -5, -5, 0, 5, -5, 0, 5, 5, 0, -5, -5, 0, 5, 5, 0, -5, 5]),
    normal: null,
    index: null,
    matrix: IDENTITY,
  };
  const data = buildDecalGeometry(
    { center: { x: 0, y: 1, z: 0 }, rotation, size: { x: 1, y: 0.5, z: 1 } },
    [wall],
  );
  assertAlmostEquals(areaXZ(data), 1, 1e-9);
  assertAlmostEquals(data.normals[1], 1, 1e-9, "the wall normal is +Y in box space");
});

Deno.test("an indexed geometry is read through its index", () => {
  const source: DecalSource = {
    position: attribute([-5, 0, -5, -5, 0, 5, 5, 0, 5, 5, 0, -5]),
    normal: null,
    index: { count: 6, getX: (i: number) => [0, 1, 2, 0, 2, 3][i] },
    matrix: IDENTITY,
  };
  const data = buildDecalGeometry(
    { center: { x: 0, y: 0, z: 0 }, rotation: UP, size: { x: 1, y: 1, z: 1 } },
    [source],
  );
  assertAlmostEquals(areaXZ(data), 1, 1e-9);
});
