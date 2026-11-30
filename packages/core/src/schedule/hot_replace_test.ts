import { assert, assertEquals, assertThrows } from "@std/assert";
import { defineComponent } from "../ecs/component.ts";
import { field } from "../ecs/schema.ts";
import type { ComponentName } from "../ecs/type_maps.ts";
import { isToyArtError, ToyArtError } from "../errors/toyart_error.ts";
import { createSimulation } from "../loop/simulation.ts";
import { defineBehavior, definePlugin, type Plugin } from "./plugin.ts";
import { Registry } from "./registry.ts";
import { hotReplaceRegistry, replaceSystemFunctions } from "./hot_replace.ts";
import { defineSystem } from "./system.ts";

const HOT = "hotCounter" as ComponentName;

/** A Plugin with one Behavior whose System adds `step` to `count` every Tick. */
function counterPlugin(
  step: number,
  fields: Parameters<typeof defineComponent>[1]["fields"] = {
    count: field.number({ default: 0 }),
  },
): Plugin {
  const component = defineComponent("hotCounter", { doc: "Counts.", fields });
  return definePlugin({
    name: "hotGame",
    behaviors: [
      defineBehavior({
        component,
        systems: {
          countUp: defineSystem({
            queries: { counters: { with: [HOT] } },
            run(_world, ctx) {
              for (const entity of ctx.queries.counters.entities) {
                (entity as unknown as Record<string, { count: number }>).hotCounter.count += step;
              }
            },
          }),
        },
      }),
    ],
  });
}

function counterOf(entity: unknown): Record<string, unknown> {
  return (entity as Record<string, Record<string, unknown>>).hotCounter;
}

function throwsCode(fn: () => unknown, code: `TAE${number}`): void {
  const error = assertThrows(fn, ToyArtError);
  assert(isToyArtError(error, code), `expected ${code}, got ${error.code}`);
}

Deno.test("hotReplace swaps System functions in place; the World keeps its data", () => {
  const simulation = createSimulation({ plugins: [counterPlugin(1)] });
  const entity = simulation.world.spawn({ [HOT]: {} } as never);
  simulation.step(2);
  assertEquals(counterOf(entity).count, 2);

  const report = simulation.hotReplace([counterPlugin(10)]);
  assertEquals(report.plugins, ["hotGame"]);
  assertEquals(report.components, []);
  assertEquals(report.skipped, []);
  simulation.step(1);
  assertEquals(counterOf(entity).count, 12);
});

Deno.test("hotReplace fills added fields with defaults and reports removed ones", () => {
  const simulation = createSimulation({
    plugins: [counterPlugin(1, { count: field.number({ default: 0 }), old: field.string() })],
  });
  const entity = simulation.world.spawn({ [HOT]: { count: 5, old: "kept" } } as never);

  const report = simulation.hotReplace([
    counterPlugin(1, {
      count: field.number({ default: 0 }),
      look: field.object({ tint: field.number({ default: 3 }) }),
    }),
  ]);
  assertEquals(report.components, [{ name: "hotCounter", added: ["look.tint"], removed: ["old"] }]);
  const data = counterOf(entity);
  assertEquals(data.count, 5);
  assertEquals(data.look, { tint: 3 });
  assertEquals(data.old, "kept");
  // New Entities use the new schema (the World forgot its cached one).
  const fresh = simulation.world.spawn({ [HOT]: {} } as never);
  assertEquals(counterOf(fresh).look, { tint: 3 });
});

Deno.test("hotReplace skips structural changes and unknown Plugins", () => {
  const simulation = createSimulation({ plugins: [counterPlugin(1)] });
  const extraSystem = definePlugin({
    name: "hotGame",
    behaviors: counterPlugin(1).behaviors,
    systems: { extra: () => {} },
  });
  const report = simulation.hotReplace([extraSystem, definePlugin({ name: "brandNew" })]);
  assertEquals(report.plugins, []);
  assertEquals(report.skipped.length, 2);
  assert(report.skipped[0].includes("hotGame"));
  assert(report.skipped[1].includes("brandNew"));
});

Deno.test("hotReplace leaves Plugin objects that are already registered alone", () => {
  const plugin = counterPlugin(1);
  const simulation = createSimulation({ plugins: [plugin] });
  const report = simulation.hotReplace([plugin]);
  assertEquals(report, { plugins: [], components: [], skipped: [] });
});

Deno.test("hot replace and replaceSystems throw TAE1115 outside dev builds", () => {
  const registry = new Registry();
  registry.register(counterPlugin(1));
  throwsCode(() => hotReplaceRegistry(registry, [counterPlugin(2)], false), "TAE1115");
  throwsCode(() => replaceSystemFunctions(registry, {}, false), "TAE1115");
});

Deno.test("replaceSystems swaps functions by full name; unknown names replace nothing", () => {
  const simulation = createSimulation({ plugins: [counterPlugin(1)] });
  const entity = simulation.world.spawn({ [HOT]: {} } as never);
  throwsCode(
    () =>
      simulation.replaceSystems({
        "hotGame.countUp": () => {},
        "hotGame.missing": () => {},
      }),
    "TAE1113",
  );
  simulation.step(1);
  assertEquals(counterOf(entity).count, 1);

  simulation.replaceSystems({ "hotGame.countUp": () => {} });
  simulation.step(1);
  assertEquals(counterOf(entity).count, 1);
});
