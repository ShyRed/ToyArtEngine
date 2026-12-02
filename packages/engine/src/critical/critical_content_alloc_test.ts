/**
 * PERF-05 allocation gate for `engine.criticalContent` and `engine.criticalHold` (M12 contract
 * §13.1): with a Level Recipe dressed from Critical Data (terrain, layout, placements), steady
 * Frames and Ticks (nothing changed, nobody held) must not allocate. Runs only with
 * `--v8-flags=--expose-gc,--min-semi-space-size=64` (`deno task test:alloc`).
 *
 * The gate runs fresh System definitions by hand (Logger and time stubbed), so the rest of the
 * Frame is not measured; the Entities are built by the first runs, so the measured runs are
 * steady.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { Logger } from "@toyart/core";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { createCriticalContentSystem, createCriticalHoldSystem } from "./critical_systems.ts";
import { criticalTestGame, testChunk, testSetting, useSetting } from "./critical_test_kit.ts";

Deno.test({
  name: "engine.criticalContent and engine.criticalHold on steady Critical Data do not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const { game, store } = await criticalTestGame();
    try {
      useSetting(game, testSetting());
      store.set(testChunk(1));
      game.step(2); // built, colliders have bodies, hold released
      const log: Logger = {
        category: "engine",
        enabled: () => false,
        debug() {},
        info() {},
        warn(error) {
          throw new Error(`unexpected warning: ${String(error)}`);
        },
        error(error) {
          throw new Error(`unexpected error: ${String(error)}`);
        },
      };
      const time = { tick: game.time.tick, fixedDelta: 1 / 60 };
      const content = createCriticalContentSystem();
      const hold = createCriticalHoldSystem();
      const contentContext = { log, time };
      const holdContext = { log, time, queries: { characters: { entities: [] } } };
      const frame = () => {
        content.run(game.world, contentContext as never);
        hold.run(game.world, holdContext as never);
      };
      for (let i = 0; i < 5; i++) frame();
      const revision = game.critical.stats().revision;
      assertEquals(revision, 1, "the Critical Data is dressed");
      const built = game.critical.stats().lastApplyMs;

      await assertNoAllocation({
        label: "engine.criticalContent on unchanged Critical Data",
        warmUp: 2_000,
        iteration: frame,
      });
      assertEquals(game.critical.stats().lastApplyMs, built, "a steady Frame never rebuilds");
    } finally {
      game.stop();
    }
  },
});
