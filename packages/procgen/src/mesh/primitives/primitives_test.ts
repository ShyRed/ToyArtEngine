import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { boundsOf } from "../mesh_ops.ts";
import { meshTriangleCount, validateMeshData } from "../mesh_data.ts";
import { outwardShare } from "../mesh_test_helpers.ts";
import { blob, icosphere } from "./blob.ts";
import { bevelledCylinder } from "./bevelled_cylinder.ts";
import { extrusion } from "./extrusion.ts";
import { lathe } from "./lathe.ts";
import { pill } from "./pill.ts";
import { defaultBevel } from "./primitive_common.ts";
import { roundedBox } from "./rounded_box.ts";

const base = { slot: "cream", family: "clay" } as const;

function expectTae7910(run: () => unknown, field: string): void {
  const error = assertThrows(run);
  assert(isToyArtError(error) && error.code === "TAE7910", String(error));
  assert(String(error.message).includes(field), error.message);
}

function triangles(mesh: { indices: Uint32Array }): number {
  return meshTriangleCount({ parts: [mesh as never], sockets: [], bounds: undefined as never });
}

Deno.test("defaultBevel follows the principles.md bevel table", () => {
  assertAlmostEquals(defaultBevel(0.2), 0.03);
  assertAlmostEquals(defaultBevel(0.04), 0.01);
  assertAlmostEquals(defaultBevel(1), 0.1);
  assertAlmostEquals(defaultBevel(5), 0.2);
  assertAlmostEquals(defaultBevel(0.1), 0.015);
});

Deno.test("roundedBox fits its size, pivot bottom-center, faces outwards", () => {
  const mesh = roundedBox({ ...base, size: { x: 2, y: 1, z: 0.5 }, radius: 0.1 });
  validateMeshData(mesh);
  const bounds = boundsOf([mesh]);
  assertAlmostEquals(bounds.min.x, -1, 1e-5);
  assertAlmostEquals(bounds.max.x, 1, 1e-5);
  assertAlmostEquals(bounds.min.y, 0, 1e-5);
  assertAlmostEquals(bounds.max.y, 1, 1e-5);
  assertAlmostEquals(bounds.max.z, 0.25, 1e-5);
  assertEquals(outwardShare(mesh), 1);
  assertEquals(triangles(mesh), 300);
  assertEquals(triangles(roundedBox({ ...base, size: { x: 1, y: 1, z: 1 }, segments: 2 })), 108);
});

Deno.test("roundedBox with radius 0 is a plain box", () => {
  const mesh = roundedBox({ ...base, size: { x: 1, y: 1, z: 1 }, radius: 0 });
  assertEquals(triangles(mesh), 12);
  assertEquals(outwardShare(mesh), 1);
});

Deno.test("bevelledCylinder, pill and lathe face outwards and fit their sizes", () => {
  const cylinder = bevelledCylinder({ ...base, radius: 0.5, height: 2, bevel: 0.05 });
  const cone = bevelledCylinder({ ...base, radius: 0.5, height: 1, taper: 0, bevel: 0.05 });
  const capsule = pill({ ...base, radius: 0.2, length: 1 });
  const vase = lathe({
    ...base,
    profile: [{ x: 0, y: 0 }, { x: 0.3, y: 0 }, { x: 0.4, y: 0.3 }, { x: 0.1, y: 0.6 }, {
      x: 0,
      y: 0.6,
    }],
  });
  for (const mesh of [cylinder, cone, capsule, vase]) {
    validateMeshData(mesh);
    assert(outwardShare(mesh) > 0.99, `outward ${outwardShare(mesh)}`);
  }
  assertAlmostEquals(boundsOf([cylinder]).max.y, 2, 1e-5);
  assertAlmostEquals(boundsOf([cylinder]).max.x, 0.5, 1e-3);
  assertAlmostEquals(boundsOf([capsule]).max.y, 1, 1e-5);
  assertAlmostEquals(boundsOf([capsule]).min.y, 0, 1e-5);
});

Deno.test("blob is seeded, rests on y = 0 and has the documented triangle counts", () => {
  const a = blob({ ...base, radius: 1, noise: 0.2, seed: 7 });
  const b = blob({ ...base, radius: 1, noise: 0.2, seed: 7 });
  const c = blob({ ...base, radius: 1, noise: 0.2, seed: 8 });
  assertEquals(a.positions, b.positions);
  assert(a.positions.some((value, i) => value !== c.positions[i]));
  assertAlmostEquals(boundsOf([a]).min.y, 0, 1e-6);
  assertEquals(icosphere(1).triangles.length / 3, 80);
  assertEquals(triangles(a), 320);
  assert(outwardShare(a) > 0.99);
  const flat = blob({ ...base, radius: 0.5, noise: 0.1, seed: 1, detail: 1, flatShaded: true });
  validateMeshData(flat);
  assertEquals(flat.positions.length / 3, 240);
  assertEquals(outwardShare(flat), 1);
});

Deno.test("extrusion sweeps either winding outwards with caps", () => {
  const square = [{ x: -0.5, y: -0.5 }, { x: 0.5, y: -0.5 }, { x: 0.5, y: 0.5 }, {
    x: -0.5,
    y: 0.5,
  }];
  for (const outline of [square, [...square].reverse()]) {
    const mesh = extrusion({ ...base, outline, height: 0.3, bevel: 0.05 });
    validateMeshData(mesh);
    assertEquals(outwardShare(mesh), 1);
    const bounds = boundsOf([mesh]);
    assertAlmostEquals(bounds.max.y, 0.3, 1e-6);
    assertAlmostEquals(bounds.max.x, 0.5, 1e-6);
  }
});

Deno.test("primitives refuse invalid sizes with TAE7910 naming the field", () => {
  expectTae7910(() => roundedBox({ ...base, size: { x: 0, y: 1, z: 1 } }), "size.x");
  expectTae7910(() => bevelledCylinder({ ...base, radius: NaN, height: 1 }), "radius");
  expectTae7910(() => pill({ ...base, radius: 1, length: -1 }), "length");
  expectTae7910(() => blob({ ...base, radius: 1, noise: -1, seed: 1 }), "noise");
  expectTae7910(() => extrusion({ ...base, outline: [], height: 1 }), "outline");
  expectTae7910(() => lathe({ ...base, profile: [{ x: -1, y: 0 }, { x: 1, y: 1 }] }), "profile");
});
