/**
 * Chunk neighborhoods (WLD-08, M04 §8): the (2r+1)^2 keys in row order, written into a reused
 * `out` array, and the Chebyshev distance.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { chunkDistance, chunkNeighborhood } from "./chunk_neighborhood.ts";

Deno.test("chunkNeighborhood fills rows z = -r..r, then x = -r..r, reusing out's objects", () => {
  const out = [{ x: 9, z: 9 }];
  const first = out[0];
  assertEquals(chunkNeighborhood({ x: -1, z: 156250 }, 1, out), 9);
  assertEquals(out[0] === first, true);
  assertEquals(out.slice(0, 9), [
    { x: -2, z: 156249 },
    { x: -1, z: 156249 },
    { x: 0, z: 156249 },
    { x: -2, z: 156250 },
    { x: -1, z: 156250 },
    { x: 0, z: 156250 },
    { x: -2, z: 156251 },
    { x: -1, z: 156251 },
    { x: 0, z: 156251 },
  ]);
});

Deno.test("radius 0 is the center; radius 16 gives 33^2 keys; a second call reuses the objects", () => {
  const out: { x: number; z: number }[] = [];
  assertEquals(chunkNeighborhood({ x: 3, z: -4 }, 0, out), 1);
  assertEquals(out[0], { x: 3, z: -4 });
  assertEquals(chunkNeighborhood({ x: 0, z: 0 }, 16, out), 33 * 33);
  const objects = [...out];
  assertEquals(chunkNeighborhood({ x: 5, z: 5 }, 16, out), 33 * 33);
  assertEquals(out.every((key, i) => key === objects[i]), true);
  assertEquals(out[0], { x: -11, z: -11 });
});

Deno.test("chunkDistance is the Chebyshev distance in Chunks", () => {
  assertEquals(chunkDistance({ x: 0, z: 0 }, { x: -3, z: 2 }), 3);
  assertEquals(chunkDistance({ x: 5, z: 5 }, { x: 5, z: 5 }), 0);
  assertEquals(chunkDistance({ x: -1, z: 10 }, { x: 2, z: -20 }), 30);
});
