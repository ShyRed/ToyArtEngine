/**
 * PERF-05 allocation gate for the M18 theme members (contract I2, §13.3, §13.5): with Text Scale,
 * High Contrast and a Colour Vision Mode on, a still UI Theme allocates nothing per `ui.flush`
 * after warm-up. Runs only under `deno task test:alloc` (`--expose-gc`).
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import { createTestUi } from "../testing/ui_test_kit.ts";

Deno.test({
  name: "ui.flush with text scale, high contrast and colour vision on does not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const { game, ui } = createTestUi();
    try {
      await game.start();
      ui.theme.textScale = 1.5;
      ui.theme.highContrast = true;
      ui.theme.colorVision = "deuteranopia";
      const internal = uiRuntimeInternal(ui);
      await internal.themeLoaded(); // the lazy high contrast and Player Colour tables
      game.advance(0.025);
      await assertNoAllocation({
        label: "ui.flush with the M18 theme members on",
        warmUp: 2_000,
        iteration: () => internal.flushFrame(),
      });
    } finally {
      game.stop();
    }
  },
});
