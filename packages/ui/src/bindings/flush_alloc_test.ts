/**
 * PERF-05 allocation gate for `ui.flush` (M05 contract §19.6, I14): 1,000 unchanged primitive
 * Bound Values (numbers, strings, booleans, each with a watcher) and a still UI Theme allocate
 * nothing per flush after warm-up. Runs only under `deno task test:alloc` (`--expose-gc`).
 *
 * @module
 */

import { assert } from "@std/assert";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import { createTestUi } from "../testing/ui_test_kit.ts";

Deno.test({
  name:
    "ui.flush with 1,000 unchanged primitive Bound Values and a still UI Theme does not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const { game, ui } = createTestUi();
    try {
      await game.start();
      const cell = ui.cell(7);
      for (let i = 0; i < 1_000; i++) {
        const kind = i % 3;
        const bound = kind === 0
          ? ui.bind(() => cell.value)
          : kind === 1
          ? ui.bind(() => "Parts")
          : ui.bind(() => cell.value > 3);
        bound.watch(() => {});
      }
      // A real-time Frame of 1.5 fixed steps leaves fractional `time.realDelta` and `time.alpha`
      // (0.5), so a fraction boxed anywhere in the flush shows up here, not only by chance.
      game.advance(0.025);
      const time = game.world.resource("time");
      assert(!Number.isInteger(time.realDelta) && !Number.isInteger(time.alpha), "fractional time");
      const internal = uiRuntimeInternal(ui);
      await assertNoAllocation({
        label: "ui.flush with 1,000 primitive Bound Values",
        warmUp: 2_000,
        iteration: () => internal.flushFrame(),
      });
    } finally {
      game.stop();
    }
  },
});
