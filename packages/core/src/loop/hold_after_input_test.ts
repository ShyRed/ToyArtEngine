/**
 * Same-Frame pause (M05 contract §11.2): a Tick Hold taken by a System in the `input` phase (as
 * `ui.navigation` does when it pushes a `holdTicks` Screen) stops that Frame's Ticks in
 * `advance()`, because the hold is read after the `input` phase; `step(n)` runs its Ticks
 * regardless (holds are ignored by step, as in M04).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { definePlugin } from "../schedule/plugin.ts";
import { defineSystem } from "../schedule/system.ts";
import { createSimulation } from "./simulation.ts";

const FRAME = 1 / 60;

/** A Simulation whose `input`-phase System takes a hold in the Frame `holdAtFrame`. */
function holdingSimulation(holdAtFrame: number) {
  const holder = { release: null as (() => void) | null };
  const simulation = createSimulation({
    plugins: [definePlugin({
      name: "inputHolder",
      doc: "Takes a Tick Hold from an input-phase System, like ui.navigation pushing a Screen.",
      systems: {
        hold: defineSystem({
          phase: "input",
          doc: "Holds Ticks in one chosen Frame.",
          run(world, ctx) {
            if (ctx.time.frame === holdAtFrame && holder.release === null) {
              holder.release = world.resource("time").hold("ui.screen:pause");
            }
          },
        }),
      },
    })],
  });
  return { simulation, holder };
}

Deno.test("a hold taken in the input phase stops that Frame's Ticks in advance()", () => {
  const { simulation, holder } = holdingSimulation(4); // Frames count from 1
  for (let frame = 0; frame < 3; frame++) assertEquals(simulation.advance(FRAME).ticksRun, 1);
  const tick = simulation.time.tick;
  const report = simulation.advance(FRAME);
  assertEquals(simulation.time.holds, ["ui.screen:pause"]);
  assertEquals(report.ticksRun, 0, "the Frame whose input phase held runs no Tick");
  assertEquals(simulation.time.tick, tick);
  holder.release!();
  assertEquals(simulation.advance(FRAME).ticksRun, 1, "Ticks resume after the release");
  simulation.dispose();
});

Deno.test("step(n) runs its Ticks even when the input phase takes a hold", () => {
  const { simulation, holder } = holdingSimulation(1);
  const tick = simulation.time.tick;
  simulation.step(3);
  assertEquals(simulation.time.holds, ["ui.screen:pause"]);
  assertEquals(simulation.time.tick, tick + 3, "step ignores holds, as in M04");
  holder.release!();
  simulation.dispose();
});
