/**
 * PERF-05 allocation gate for the settings store's per-Frame work (M18 contract I2, §3): once the
 * Game is linked (`gameLink`) and no field waits for it, the end-of-Frame `flushToStorage` (locale
 * sync, the linked-fields sync, no save while clean) allocates nothing. Runs only under
 * `deno task test:alloc` (`--expose-gc`).
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { setLogLevel } from "@toyart/core";
import { createGame } from "../create_game.ts";
import type { SettingsStoreInternal } from "./settings_store.ts";

setLogLevel("physics", "error");

Deno.test({
  name: "the settings store's per-Frame sync does not allocate when nothing changed",
  ignore: !canMeasureAllocation,
  async fn() {
    const game = createGame({ headless: true, settings: { storage: "memory" } });
    try {
      game.settings.update({
        accessibility: { aimAssist: true, gameSpeed: 0.8, jumpAssist: true },
      });
      game.step(2); // links the Game, applies the waiting fields, saves once
      const store = game.settings as SettingsStoreInternal;
      await assertNoAllocation({
        label: "settings flushToStorage (linked, clean)",
        warmUp: 5_000,
        iteration: () => store.flushToStorage(),
      });
    } finally {
      game.stop();
    }
  },
});
