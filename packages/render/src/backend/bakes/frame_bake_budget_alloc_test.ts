/**
 * I4 allocation gate of the shared bake budget (M23 contract §1 I4, §9.3; `deno task test:alloc`):
 * beginning a Frame, asking whether it is open and spending submit time allocate nothing once
 * warm, rest Frames included. Runs only with `--v8-flags=--expose-gc`; ignored under plain
 * `deno test`.
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { FrameBakeBudget } from "./frame_bake_budget.ts";

/** Integer submit times (a fractional call argument would box in the harness). */
const SUBMITS = [0, 1, 2, 7];

Deno.test({
  name: "FrameBakeBudget: a Frame's begin, open and spend allocate nothing",
  ignore: !canMeasureAllocation,
  async fn() {
    const budget = new FrameBakeBudget();
    let step = 0;
    let open = 0;
    await assertNoAllocation({
      label: "FrameBakeBudget",
      warmUp: 20_000,
      iteration: () => {
        budget.beginFrame();
        if (budget.open) {
          open++;
          budget.spend(SUBMITS[step & 3]);
          budget.spend(SUBMITS[(step + 1) & 3]);
        }
        step++;
      },
    });
    if (open === 0) throw new Error("the budget never opened");
  },
});
