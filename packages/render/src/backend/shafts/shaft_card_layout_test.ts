import { assertAlmostEquals, assertEquals } from "@std/assert";
import { rotatedUp, writeShaftCardMatrix } from "./shaft_card_layout.ts";

function column(m: Float32Array, c: number): number[] {
  return [m[c * 4], m[c * 4 + 1], m[c * 4 + 2]];
}

function dot(a: number[], b: number[]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

Deno.test("a card extends along its axis by size.y and faces the camera around it", () => {
  const out = new Float32Array(16);
  const axis = { x: 0, y: 0.8, z: 0.6 };
  writeShaftCardMatrix(out, 0, { x: 1, y: 2, z: 3 }, axis, { x: 10, y: 0, z: 0 }, 2, 8);
  const right = column(out, 0);
  const up = column(out, 1);
  const normal = column(out, 2);
  assertAlmostEquals(Math.hypot(...right), 2, 1e-6);
  assertAlmostEquals(up[1], 6.4, 1e-5);
  assertAlmostEquals(up[2], 4.8, 1e-5);
  assertAlmostEquals(dot(right, up), 0, 1e-5);
  assertAlmostEquals(dot(normal, up), 0, 1e-5);
  // The normal leans toward the camera (+x).
  assertAlmostEquals(Math.abs(normal[0]), 1, 1e-5);
  assertEquals([out[12], out[13], out[14], out[15]], [1, 2, 3, 1]);
});

Deno.test("a camera looking along the axis still gives an orthonormal card", () => {
  const out = new Float32Array(32);
  writeShaftCardMatrix(
    out,
    16,
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 1, z: 0 },
    { x: 0, y: 5, z: 0 },
    1,
    1,
  );
  const right = [out[16], out[17], out[18]];
  assertAlmostEquals(Math.hypot(...right), 1, 1e-6);
  assertAlmostEquals(right[1], 0, 1e-6);
});

Deno.test("rotatedUp is the local +Y axis of a rotation", () => {
  const out = { x: 0, y: 0, z: 0 };
  rotatedUp({ x: 0, y: 0, z: 0, w: 1 }, out);
  assertEquals(out, { x: 0, y: 1, z: 0 });
  const half = Math.SQRT1_2; // 90° about x: +Y becomes +Z
  rotatedUp({ x: half, y: 0, z: 0, w: half }, out);
  assertAlmostEquals(out.z, 1, 1e-9);
  assertAlmostEquals(out.y, 0, 1e-9);
});
