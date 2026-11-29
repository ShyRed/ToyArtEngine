/**
 * PERF-05 gate for Chunk Keys (`deno task test:alloc`, M04 §17.6, D14): 100 000
 * `chunkKeyOf(p, out)` and `chunkNeighborhood(c, 2, out)` calls allocate nothing. Runs only with
 * `--v8-flags=--expose-gc,--min-semi-space-size=64`; ignored under plain `deno test`.
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { chunkKeyOf, type MutableChunkKey } from "./chunk_key.ts";
import { chunkNeighborhood } from "./chunk_neighborhood.ts";

Deno.test({
  name: "chunkKeyOf(p, out) and chunkNeighborhood(c, 2, out) allocate nothing",
  ignore: !canMeasureAllocation,
  async fn() {
    const positions = Array.from({ length: 100 }, (_, i) => ({
      x: (i - 50) * 97.25 + 1e7,
      z: -(i * 63.5) - 0.5,
    }));
    const out: MutableChunkKey = { x: 0, z: 0 };
    const ring: MutableChunkKey[] = Array.from({ length: 25 }, () => ({ x: 0, z: 0 }));
    let sum = 0;
    await assertNoAllocation({
      label: "100 chunkKeyOf + 100 chunkNeighborhood(r = 2) calls",
      warmUp: 2_000,
      iterations: 1_000,
      iteration: () => {
        for (let i = 0; i < 100; i++) {
          chunkKeyOf(positions[i], out);
          sum += chunkNeighborhood(out, 2, ring);
        }
      },
    });
    if (sum === 0) throw new Error("no keys written");
  },
});
