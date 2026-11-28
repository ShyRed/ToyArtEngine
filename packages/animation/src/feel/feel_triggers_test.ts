import { assert, assertEquals, assertThrows } from "@std/assert";
import { createSimulation, definePlugin, defineSystem, isToyArtError } from "@toyart/core";
import { animationPlugin } from "../animation_plugin.ts";
import { FEEL_COMPONENT_NAMES } from "./feel_components.ts";
import { playCutout, squash, type SquashKind } from "./feel_triggers.ts";

Deno.test("squash and playCutout outside a Tick phase throw TAE5004", () => {
  const simulation = createSimulation({ plugins: [animationPlugin] });
  const toy = simulation.world.spawn({ transform: {} });
  const outside = assertThrows(() => squash(simulation.world, toy, "land"));
  assert(isToyArtError(outside, "TAE5004"));
  assertThrows(() => playCutout(simulation.world, toy, "flip"));
  simulation.dispose();
});

Deno.test("an unknown kind throws TAE5005 with did-you-mean", () => {
  const simulation = createSimulation({ plugins: [animationPlugin] });
  const toy = simulation.world.spawn({ transform: {} });
  const error = assertThrows(() => squash(simulation.world, toy, "lnd" as SquashKind));
  assert(isToyArtError(error, "TAE5005"));
  assert(error.message.includes("land"));
  simulation.dispose();
});

Deno.test("squash inside a Tick stamps kind, Tick and intensity (adds squash when missing)", () => {
  const trigger = definePlugin({
    name: "feelTest",
    systems: {
      land: defineSystem({
        phase: "tick",
        run(world) {
          for (const entity of world.entities) squash(world, entity, "land", 0.5);
        },
      }),
    },
  });
  const simulation = createSimulation({ plugins: [animationPlugin, trigger] });
  const toy = simulation.world.spawn({ transform: {} });
  simulation.step(1);
  const data = simulation.world.get(toy.id)?.squash;
  assertEquals([data?.kind, data?.intensity], ["land", 0.5]);
  simulation.dispose();
});

Deno.test("every feel Component is registered and visual", () => {
  const simulation = createSimulation({ plugins: [animationPlugin] });
  for (const name of FEEL_COMPONENT_NAMES) {
    assertEquals(simulation.registry.component(name)?.visual, true, name);
  }
  simulation.dispose();
});

Deno.test("a new trigger replaces a running one (kind and start Tick)", () => {
  const trigger = definePlugin({
    name: "feelReplace",
    systems: {
      press: defineSystem({
        phase: "tick",
        run(world, ctx) {
          const tick = ctx.time.tick;
          for (const entity of world.entities) {
            if (tick === 1) squash(world, entity, "land");
            if (tick === 3) squash(world, entity, "jump", 2);
            if (tick === 4) playCutout(world, entity, "popIn");
            if (tick === 6) playCutout(world, entity, "fold");
          }
        },
      }),
    },
  });
  const simulation = createSimulation({ plugins: [animationPlugin, trigger] });
  const toy = simulation.world.spawn({ transform: {} });
  simulation.step(8);
  const data = simulation.world.get(toy.id);
  assertEquals([data?.squash?.kind, data?.squash?.startTick], ["jump", 3]);
  assertEquals(data?.squash?.intensity, 1, "intensity is clamped to 0..1");
  assertEquals([data?.cutoutMotion?.action, data?.cutoutMotion?.actionStartTick], ["fold", 6]);
  simulation.dispose();
});
