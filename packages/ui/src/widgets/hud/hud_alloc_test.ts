/**
 * PERF-05 allocation gate for the HUD kit (UI-23, M22 contract §14): still HUD widgets (bars with
 * and without an icon at a fractional fill, hearts at half a heart, a counter with an icon, a timer
 * on a fractional second) allocate nothing per flush after warm-up, so a HUD on screen during
 * gameplay costs no garbage per Frame. Runs only under `deno task test:alloc` (`--expose-gc`).
 *
 * Every widget of one kind shares one Game selector, as a Game's HUD usually does; how V8 treats a
 * Game's own fractional selector at a polymorphic call site is the Game's cost, not the widget's.
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { createScreenTestUi } from "../../screens/screen_test_support.ts";
import { uiRuntimeInternal } from "../../ui_runtime.ts";
import { hudBar } from "./hud_bar.ts";
import { hudCounter } from "./hud_counter.ts";
import { hudHearts } from "./hud_hearts.ts";
import { hudTimer } from "./hud_timer.ts";

Deno.test({
  name:
    "ui.flush with still HUD widgets (bars, hearts, counter with icon, timer) does not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const { game, ui } = createScreenTestUi();
    try {
      await game.start();
      const state = { fill: 0.37, health: 2.5, count: 7, seconds: 12.5 };
      const fill = () => state.fill;
      for (let i = 0; i < 20; i++) {
        ui.mount("top-left", hudBar(ui, { value: fill, labelKey: "hud.health" }).element);
      }
      ui.mount(
        "top-left",
        hudBar(ui, { value: fill, labelKey: "hud.health", icon: "activity" }).element,
      );
      ui.mount("top-left", hudHearts(ui, { value: () => state.health, max: () => 3 }).element);
      ui.mount(
        "top-left",
        hudCounter(ui, { key: "hud.gears", count: () => state.count, icon: "coins" }).element,
      );
      ui.mount(
        "top-left",
        hudTimer(ui, { seconds: () => state.seconds, labelKey: "hud.time" }).element,
      );
      // Past the counter's count-up and every one-shot motion.
      for (let i = 0; i < 120; i++) game.advance(1 / 60);
      const internal = uiRuntimeInternal(ui);
      await assertNoAllocation({
        label: "ui.flush with still HUD widgets",
        warmUp: 20_000,
        iteration: () => internal.flushFrame(),
      });
    } finally {
      game.stop();
    }
  },
});
