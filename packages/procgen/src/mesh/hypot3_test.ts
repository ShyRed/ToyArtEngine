/**
 * `hypot3` returns exactly what `Math.hypot` returns for three values (M23 §9.1): Mesh Detail
 * uses it so its values, and the Generation Cache entries built from them, stay the same.
 */

import { assertEquals } from "@std/assert";
import { hypot3 } from "./hypot3.ts";

/** A fixed pseudo-random sequence in [-0.5, 0.5). */
function sequence(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return state / 4294967296 - 0.5;
  };
}

Deno.test("hypot3 equals Math.hypot bit for bit on doubles, float32 normals and tiny values", () => {
  const next = sequence(7);
  const normals = new Float32Array(3);
  let mismatches = 0;
  for (let i = 0; i < 100_000; i++) {
    const scale = i % 5 === 0 ? 1e-3 : i % 7 === 0 ? 1e6 : 1;
    const x = next() * scale, y = next() * scale, z = next() * scale;
    if (!Object.is(hypot3(x, y, z), Math.hypot(x, y, z))) mismatches++;
    normals[0] = x;
    normals[1] = y;
    normals[2] = z;
    const [nx, ny, nz] = normals;
    if (!Object.is(hypot3(nx, ny, nz), Math.hypot(nx, ny, nz))) mismatches++;
  }
  assertEquals(mismatches, 0);
});

Deno.test("hypot3 handles zero, infinity and NaN like Math.hypot", () => {
  const cases: [number, number, number][] = [
    [0, 0, 0],
    [-0, 0, -0],
    [3, 4, 0],
    [0, 0, 1],
    [Infinity, NaN, 1],
    [NaN, 1, 2],
    [-Infinity, 0, 0],
    [1e-300, 1e-300, 1e-300],
    [1e300, 1e300, 1e300],
  ];
  for (const [x, y, z] of cases) {
    assertEquals(hypot3(x, y, z), Math.hypot(x, y, z), `${x}, ${y}, ${z}`);
  }
});
