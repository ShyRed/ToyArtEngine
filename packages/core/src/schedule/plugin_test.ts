import { assert, assertEquals, assertThrows } from "@std/assert";
import { defineResource } from "../ecs/resource.ts";
import { isToyArtError } from "../errors/toyart_error.ts";
import { createSimulation } from "../loop/simulation.ts";
import { deriveSeed } from "../random/derive_seed.ts";
import { definePlugin, type Plugin } from "./plugin.ts";

/** A Plugin whose setup and disposer append to `log`. */
function logged(name: string, log: string[], plugins: Plugin[] = []): Plugin {
  return definePlugin({
    name,
    plugins,
    setup: () => {
      log.push(`setup ${name}`);
      return () => void log.push(`dispose ${name}`);
    },
  });
}

Deno.test("definePlugin fills empty lists and keeps the given parts", () => {
  const setup = () => {};
  const plugin = definePlugin({ name: "hello", doc: "Hello.", setup });
  assertEquals(plugin.kind, "plugin");
  assertEquals(plugin.doc, "Hello.");
  assertEquals(
    [plugin.plugins, plugin.components, plugin.resources, plugin.events, plugin.behaviors],
    [[], [], [], [], []],
  );
  assertEquals(plugin.systems, {});
  assertEquals(plugin.setup, setup);
  assertEquals("setup" in definePlugin({ name: "bare" }), false);
});

Deno.test("setups run in registration order; disposers run in reverse on dispose", () => {
  const log: string[] = [];
  const base = logged("base", log);
  const simulation = createSimulation({
    plugins: [logged("first", log, [base]), logged("second", log, [base])],
  });
  assertEquals(log, ["setup base", "setup first", "setup second"]);
  simulation.dispose();
  assertEquals(log.slice(3), ["dispose second", "dispose first", "dispose base"]);
});

Deno.test("setup runs outside phases, after every Resource exists, with its own context", () => {
  const seen: Record<string, unknown> = {};
  const Late = defineResource("pluginTestLate", { doc: "Registered last.", create: () => 7 });
  const early = definePlugin({
    name: "early",
    setup: (world, ctx) => {
      seen.phase = world.phase;
      seen.isDeferring = world.isDeferring;
      // A Resource of a Plugin registered after this one already exists.
      seen.late = (world.resource as (name: string) => unknown)("pluginTestLate");
      seen.registryHasLate = ctx.registry.resources().some((r) => r.name === "pluginTestLate");
      seen.log = ctx.log.category;
      seen.random = ctx.random.seed;
    },
  });
  const late = definePlugin({ name: "late", resources: [Late] });
  createSimulation({ seed: 5, plugins: [early, late] });
  assertEquals(seen, {
    phase: null,
    isDeferring: false,
    late: 7,
    registryHasLate: true,
    log: "early",
    random: deriveSeed(5, "plugin", "early"),
  });
});

Deno.test("setup may spawn Entities; they are live at once", () => {
  const plugin = definePlugin({
    name: "spawner",
    setup: (world) => void world.spawn({ name: { value: "toy" } }),
  });
  const simulation = createSimulation({ plugins: [plugin] });
  assertEquals(simulation.world.findByName("toy")?.name?.value, "toy");
});

Deno.test("a failing setup runs the disposers collected so far, in reverse, and rethrows", () => {
  const log: string[] = [];
  const broken = definePlugin({
    name: "broken",
    setup: () => {
      throw new Error("setup failed");
    },
  });
  const error = assertThrows(() =>
    createSimulation({ plugins: [logged("a", log), logged("b", log), broken] })
  );
  assertEquals((error as Error).message, "setup failed");
  assertEquals(log, ["setup a", "setup b", "dispose b", "dispose a"]);
});

Deno.test("Plugin registration errors surface from createSimulation", () => {
  const error = assertThrows(() => createSimulation({ plugins: [definePlugin({ name: "core" })] }));
  assert(isToyArtError(error, "TAE1201"), String(error));
});
