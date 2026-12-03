/**
 * PERF-05 gate for Streaming Rings (`deno task test:alloc`, M13 §5): walking across Chunks with
 * `ChunkStreamer.update(p, out)` and timing Frames with `FrameBudget` allocate nothing once `out`
 * holds enough transition objects. Runs only with `--v8-flags=--expose-gc,--min-semi-space-size=64`;
 * ignored under plain `deno test`.
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { ChunkStreamer, type ChunkTransition } from "./chunk_streamer.ts";
import { FrameBudget } from "./frame_budget.ts";

Deno.test({
  name: "ChunkStreamer.update and FrameBudget allocate nothing in the steady state",
  ignore: !canMeasureAllocation,
  async fn() {
    const streamer = new ChunkStreamer();
    const out: ChunkTransition[] = [];
    const position = { x: 32, y: 0, z: 32 };
    streamer.teleport(position, out); // fills out with the most objects a move needs
    const clock = { ms: 0 }; // an object field: a captured `let` double would box
    const budget = new FrameBudget(2, () => clock.ms);
    let sum = 0;
    let step = 0;
    await assertNoAllocation({
      label: "100 Frames walking at 50 m/s across Chunks",
      warmUp: 200,
      iterations: 200,
      iteration: () => {
        for (let i = 0; i < 100; i++) {
          step++;
          // Back and forth along x over 20 Chunks, 0.8 m per Frame.
          const phase = step % 3200;
          position.x = 32 + (phase < 1600 ? phase : 3200 - phase) * 0.8;
          budget.begin(0.1);
          sum += streamer.update(position, out);
          while (budget.hasTime()) {
            clock.ms += 0.5;
            budget.spend(0.5);
          }
          budget.end();
        }
        sum += budget.stats.p95Ms > 0 ? 1 : 0;
      },
    });
    if (sum === 0) throw new Error("no transitions written");
  },
});
