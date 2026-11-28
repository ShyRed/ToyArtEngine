/**
 * PERF-05 allocation gate for `engine.feelTriggers` (M03 contract §16.6, U11): 64 landing events
 * (plus 8 jumps) per Tick from a fake backend, every one on an Entity with a `squash` Component.
 * Runs only with `--v8-flags=--expose-gc,--min-semi-space-size=64` (`deno task test:alloc`).
 *
 * The physics Plugin is registered for its event types but never loaded, so no Rapier runs; a test
 * System emits pre-built payloads. `animation.feel` is disabled so the gate measures the glue.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import {
  createSimulation,
  definePlugin,
  defineSystem,
  type EntityId,
  setLogLevel,
  type Simulation,
} from "@toyart/core";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { animationPlugin } from "@toyart/animation";
import { createPhysicsPlugin } from "@toyart/physics";
import { createStylePlugin } from "@toyart/style";
import { feelTriggersSystem } from "./feel_triggers_system.ts";

const LANDINGS_PER_TICK = 64;
const JUMPS_PER_TICK = 8;

/** A simulation whose fake backend emits 64 landings and 8 jumps per Tick on squash Entities. */
function simulationWithLandings(): Simulation {
  const landed: { entity: EntityId; speed: number; ground: EntityId | null }[] = [];
  const jumped: { entity: EntityId; kind: "ground" }[] = [];
  const fakeBackend = defineSystem({
    phase: "tick",
    doc: "Emits pre-built characterLanded and characterJumped payloads (no Rapier).",
    run(_world, ctx) {
      for (let i = 0; i < landed.length; i++) ctx.events.emit("characterLanded", landed[i]);
      for (let i = 0; i < jumped.length; i++) ctx.events.emit("characterJumped", jumped[i]);
    },
  });
  const simulation = createSimulation({
    validate: false,
    onSystemError: "throw",
    plugins: [
      createStylePlugin({ style: "storybook" }),
      animationPlugin,
      createPhysicsPlugin(),
      definePlugin({
        name: "feelGate",
        doc: "engine.feelTriggers with a fake backend.",
        systems: { feelTriggers: feelTriggersSystem, fakeBackend },
      }),
    ],
  });
  for (let i = 0; i < LANDINGS_PER_TICK; i++) {
    const entity = simulation.world.spawn({ transform: {}, squash: {} }).id;
    // Speeds from 0.5 to 12 m/s: some below minSpeed (skipped), some at full speed.
    landed.push({ entity, speed: 0.5 + (i * 11.5) / (LANDINGS_PER_TICK - 1), ground: null });
    if (i < JUMPS_PER_TICK) jumped.push({ entity, kind: "ground" });
  }
  simulation.setSystemEnabled("animation.feel", false);
  return simulation;
}

Deno.test({
  name: "engine.feelTriggers with 64 landings per Tick does not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    setLogLevel("physics", "off"); // TAE6001: the physics Plugin is never loaded on purpose
    const simulation = simulationWithLandings();
    try {
      simulation.step(1);
      const squashed = simulation.world.entities.filter((e) => e.squash?.kind === "land").length;
      assertEquals(squashed > 0 && squashed < LANDINGS_PER_TICK, true, "some landings squash");
      await assertNoAllocation({
        label: "step(1) with 64 landing events",
        warmUp: 5_000,
        iteration: () => simulation.step(1),
      });
    } finally {
      simulation.dispose();
      setLogLevel("physics", "info");
    }
  },
});
