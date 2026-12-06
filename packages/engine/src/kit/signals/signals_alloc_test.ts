/**
 * PERF-05 allocation gate for `kitSignals.evaluate` (M16 contract §7): 8 switches, 8 pressure
 * plates, 8 timers and 16 gates of every op evaluated in steady state (no Signal changes, so no
 * `signalChanged` payloads). Runs only with `--v8-flags=--expose-gc,--min-semi-space-size=64`
 * (`deno task test:alloc`).
 *
 * The System runs by hand with a built context (as `kit_grid_colliders_alloc_test.ts` does), so
 * only the evaluation pass is measured.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { kitPlugins } from "../kit_plugin.ts";
import { handContext, kitGame } from "../combat/kit_test_support.ts";
import { evaluateSignalsSystem } from "./signal_sources.ts";

const OPS = ["and", "or", "xor", "not"] as const;
const TIMER_MODES = ["delay", "pulse", "repeat"] as const;

Deno.test({
  name: "kitSignals.evaluate over 40 sources and gates does not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const game = kitGame([kitPlugins.signals()]);
    try {
      const world = game.world;
      const switches = [];
      const plates = [];
      const timers = [];
      const gates = [];
      for (let i = 0; i < 8; i++) {
        switches.push(world.spawn({ signalSwitch: { signal: `switch${i}`, on: i % 2 === 0 } }));
        plates.push(world.spawn({ pressurePlate: { signal: `plate${i}` } }));
        timers.push(world.spawn({
          signalTimer: {
            input: `switch${i}`,
            output: `timer${i}`,
            mode: TIMER_MODES[i % 3],
            delayS: 0.5,
          },
        }));
      }
      for (let i = 0; i < 16; i++) {
        gates.push(world.spawn({
          signalGate: {
            inputs: [`switch${i % 8}`, `plate${(i + 1) % 8}`, `timer${(i + 2) % 8}`],
            op: OPS[i % 4],
            output: `gate${i}`,
          },
        }));
      }
      const context = handContext(game, { switches, plates, timers, gates });
      const run = () => evaluateSignalsSystem.run(world, context);
      run();
      const signals = world.resource("signals");
      assertEquals(signals.get("switch0"), true);
      assertEquals(signals.get("gate3"), true, "not (NOR) of three Signals that are off");
      await assertNoAllocation({ label: "kitSignals.evaluate", warmUp: 5_000, iteration: run });
    } finally {
      game.stop();
    }
  },
});
