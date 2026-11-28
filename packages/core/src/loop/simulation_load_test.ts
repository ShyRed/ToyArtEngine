/**
 * Simulation.load() and Plugin.load (M02 contract §3.1): order, once, rejection, phase and dispose
 * rules.
 *
 * @module
 */

import { assert, assertEquals, assertRejects, assertStrictEquals, assertThrows } from "@std/assert";
import { isToyArtError, type ToyArtError } from "../errors/toyart_error.ts";
import { definePlugin, type Plugin, type PluginContext } from "../schedule/plugin.ts";
import { defineSystem } from "../schedule/system.ts";
import { createSimulation } from "./simulation.ts";

/** A Plugin whose load appends "<name>:start" and "<name>:end" around an awaited microtask. */
function loading(name: string, log: string[], fail?: Error): Plugin {
  return definePlugin({
    name,
    async load() {
      log.push(`${name}:start`);
      await Promise.resolve();
      if (fail !== undefined) throw fail;
      log.push(`${name}:end`);
    },
  });
}

Deno.test("definePlugin keeps load and omits it when absent", () => {
  const load = () => Promise.resolve();
  assertStrictEquals(definePlugin({ name: "withLoad", load }).load, load);
  assert(!("load" in definePlugin({ name: "withoutLoad" })));
});

Deno.test("load() awaits every Plugin's load once, one at a time, in registration order", async () => {
  const log: string[] = [];
  const simulation = createSimulation({
    plugins: [loading("first", log), loading("second", log)],
  });
  assertEquals(simulation.loaded, false);
  assertEquals(log, [], "createSimulation runs no load");
  await simulation.load();
  assertEquals(log, ["first:start", "first:end", "second:start", "second:end"]);
  assertEquals(simulation.loaded, true);
  simulation.dispose();
});

Deno.test("later load() calls return the same promise and run nothing again", async () => {
  const log: string[] = [];
  const simulation = createSimulation({ plugins: [loading("only", log)] });
  const first = simulation.load();
  assertStrictEquals(simulation.load(), first);
  await first;
  await simulation.load();
  assertEquals(log, ["only:start", "only:end"]);
  simulation.dispose();
});

Deno.test("loaded is true at once when no Plugin has load", async () => {
  const simulation = createSimulation({ plugins: [definePlugin({ name: "plain" })] });
  assertEquals(simulation.loaded, true);
  await simulation.load();
  assertEquals(simulation.loaded, true);
  simulation.dispose();
});

Deno.test("load runs after every setup and receives the setup's World and context", async () => {
  const order: string[] = [];
  let setupContext: PluginContext | undefined;
  let loadContext: PluginContext | undefined;
  const early = definePlugin({
    name: "early",
    setup(_world, ctx) {
      setupContext = ctx;
      order.push("early.setup");
    },
    load(world, ctx) {
      loadContext = ctx;
      order.push(`early.load:${world.size}`);
      return Promise.resolve();
    },
  });
  const late = definePlugin({
    name: "late",
    setup: (world) => {
      world.spawn({ transform: {} });
      order.push("late.setup");
    },
  });
  const simulation = createSimulation({ plugins: [early, late] });
  assertEquals(order, ["early.setup", "late.setup"]);
  await simulation.load();
  assertEquals(order, ["early.setup", "late.setup", "early.load:1"]);
  assertStrictEquals(loadContext, setupContext);
  simulation.dispose();
});

Deno.test("a rejecting load rejects load() with that error and later loads do not run", async () => {
  const log: string[] = [];
  const failure = new Error("wasm failed");
  const simulation = createSimulation({
    plugins: [loading("first", log), loading("broken", log, failure), loading("third", log)],
  });
  const error = await assertRejects(() => simulation.load());
  assertStrictEquals(error, failure);
  assertEquals(log, ["first:start", "first:end", "broken:start"]);
  assertEquals(simulation.loaded, false);
  simulation.dispose();
});

Deno.test("after a rejection, load() retries from the failed Plugin; loads that succeeded do not run again", async () => {
  const log: string[] = [];
  let failures = 1;
  const flaky = definePlugin({
    name: "flaky",
    async load() {
      log.push("flaky:start");
      await Promise.resolve();
      if (failures-- > 0) throw new Error("network hiccup");
      log.push("flaky:end");
    },
  });
  const simulation = createSimulation({
    plugins: [loading("first", log), flaky, loading("third", log)],
  });
  await assertRejects(() => simulation.load(), Error, "network hiccup");
  assertEquals(simulation.loaded, false);
  await simulation.load();
  assertEquals(log, [
    "first:start",
    "first:end",
    "flaky:start",
    "flaky:start",
    "flaky:end",
    "third:start",
    "third:end",
  ]);
  assertEquals(simulation.loaded, true);
  assertStrictEquals(simulation.load(), simulation.load(), "resolved: the same promise again");
  simulation.dispose();
});

Deno.test("load() inside a phase throws TAE1110", () => {
  let caught: unknown;
  const caller = definePlugin({
    name: "caller",
    load: () => Promise.resolve(),
    systems: {
      callLoad: defineSystem({
        run: () => {
          try {
            void simulation.load();
          } catch (error) {
            caught = error;
          }
        },
      }),
    },
  });
  const simulation = createSimulation({ plugins: [caller] });
  simulation.step(1);
  assert(isToyArtError(caught, "TAE1110"), String(caught));
  simulation.dispose();
});

Deno.test("load() after dispose() throws TAE1111", () => {
  const simulation = createSimulation({ plugins: [loading("late", [])] });
  simulation.dispose();
  const error = assertThrows(() => simulation.load()) as ToyArtError;
  assert(isToyArtError(error, "TAE1111"));
});

Deno.test("dispose() while a load is pending runs the disposer and starts no further load", async () => {
  const log: string[] = [];
  let release!: () => void;
  const pending = new Promise<void>((resolve) => (release = resolve));
  const slow = definePlugin({
    name: "slow",
    setup: () => () => void log.push("slow:disposed"),
    async load() {
      log.push("slow:start");
      await pending;
      log.push("slow:end");
    },
  });
  const simulation = createSimulation({ plugins: [slow, loading("after", log)] });
  const loadPromise = simulation.load();
  await Promise.resolve();
  simulation.dispose();
  assertEquals(log, ["slow:start", "slow:disposed"]);
  release();
  await loadPromise;
  assertEquals(log, ["slow:start", "slow:disposed", "slow:end"], "the next load never started");
  assertEquals(simulation.loaded, false);
});

Deno.test("Ticks may run before load() resolved", async () => {
  let ticks = 0;
  const simulation = createSimulation({
    plugins: [
      definePlugin({
        name: "counter",
        load: () => Promise.resolve(),
        systems: { count: () => void ticks++ },
      }),
    ],
  });
  simulation.step(2);
  assertEquals(ticks, 2);
  await simulation.load();
  simulation.step(1);
  assertEquals(ticks, 3);
  simulation.dispose();
});
