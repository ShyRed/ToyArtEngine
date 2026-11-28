/**
 * Blend space weights (ANI-05, M04 §13.2 vectors): 1D linear between neighbors, 2D gradient bands
 * summing to 1 inside [0, 1], and `nativeSpeed` playback rates clamped to 0.5..1.6.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { blend1dWeights, blend2dWeights, blendPointRate } from "./blend_spaces.ts";

Deno.test("1D at 3.5 m/s over idle 0, walk 2, run 5: walk 0.5, run 0.5, rates 1.6 and 0.7", () => {
  const out = new Float64Array(3);
  blend1dWeights([0, 2, 5], 3.5, out);
  assertEquals([...out], [0, 0.5, 0.5]);
  assertEquals(blendPointRate(3.5, 2), 1.6);
  assertAlmostEquals(blendPointRate(3.5, 5), 0.7, 1e-12);
  assertEquals(blendPointRate(3.5, undefined), 1);
  blend1dWeights([0, 2, 5], -1, out);
  assertEquals([...out], [1, 0, 0]);
  blend1dWeights([0, 2, 5], 9, out);
  assertEquals([...out], [0, 0, 1]);
});

Deno.test("2D gradient bands: the §13.2 vectors and sums of 1 on a 21x21 grid", () => {
  const xs = [0, 0, 2, -2];
  const ys = [0, 2, 0, 0];
  const out = new Float64Array(4);
  blend2dWeights(xs, ys, 0, 1, out);
  assertEquals([...out].map((w) => Math.round(w * 1e9) / 1e9), [0.5, 0.5, 0, 0]);
  blend2dWeights(xs, ys, 1, 0, out);
  assertEquals([...out].map((w) => Math.round(w * 1e9) / 1e9), [0.5, 0, 0.5, 0]);
  for (let i = 0; i <= 20; i++) {
    for (let j = 0; j <= 20; j++) {
      blend2dWeights(xs, ys, -2 + i * 0.2, -1 + j * 0.15, out);
      const sum = out.reduce((a, b) => a + b, 0);
      assertAlmostEquals(sum, 1, 1e-9);
      assert(out.every((w) => w >= 0 && w <= 1));
    }
  }
});
