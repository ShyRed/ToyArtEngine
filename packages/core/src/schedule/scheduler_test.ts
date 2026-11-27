import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, ToyArtError } from "../errors/toyart_error.ts";
import { definePlugin, type Plugin } from "./plugin.ts";
import { Registry } from "./registry.ts";
import { describeSchedule, resolveSchedule } from "./scheduler.ts";
import { defineSystem } from "./system.ts";

const noop = () => {};

/** Register the Plugins in order and resolve their schedule. */
function schedule(...plugins: Plugin[]) {
  const registry = new Registry();
  for (const plugin of plugins) registry.register(plugin);
  return resolveSchedule(registry.systemRecords());
}

/** Full System names of one phase, in resolved order. */
function namesOf(plugins: Plugin[], phase: "input" | "preTick" | "tick" | "postTick") {
  return schedule(...plugins).byPhase[phase].map((system) => system.name);
}

const input = definePlugin({
  name: "input",
  systems: {
    poll: defineSystem({ phase: "input", run: noop }),
    latch: defineSystem({ phase: "preTick", run: noop }),
  },
});
const animation = definePlugin({
  name: "animation",
  systems: { tweens: defineSystem({ phase: "postTick", labels: ["animation"], run: noop }) },
});
const hello = definePlugin({
  name: "hello",
  systems: {
    move: defineSystem({ run: noop }),
    bump: defineSystem({ after: ["move"], run: noop }),
    squashOnBump: defineSystem({ phase: "postTick", before: ["animation.tweens"], run: noop }),
  },
});

Deno.test("describeSchedule prints the contract table character for character", () => {
  const table = describeSchedule(schedule(input, animation, hello).rows);
  assertEquals(
    table,
    "phase       #  system               plugin     after / before\n" +
      "input       1  input.poll           input\n" +
      "preTick     1  input.latch          input\n" +
      "tick        1  hello.move           hello\n" +
      "tick        2  hello.bump           hello      after hello.move\n" +
      "postTick    1  hello.squashOnBump   hello      before animation.tweens\n" +
      "postTick    2  animation.tweens     animation\n",
  );
});

Deno.test("describeSchedule widens columns past their minimum and prints labels as written", () => {
  const longNames = definePlugin({
    name: "aVeryLongPluginName",
    systems: {
      aSystemWithAVeryLongName: defineSystem({
        phase: "preRender",
        after: ["physicsWriteback", "first"],
        before: ["aVeryLongPluginName.last"],
        run: noop,
      }),
      first: defineSystem({ phase: "preRender", run: noop }),
      last: defineSystem({ phase: "preRender", run: noop }),
    },
  });
  assertEquals(
    describeSchedule(schedule(longNames).rows),
    "phase       #  system                                        plugin               after / before\n" +
      "preRender   1  aVeryLongPluginName.first                     aVeryLongPluginName\n" +
      "preRender   2  aVeryLongPluginName.aSystemWithAVeryLongName  aVeryLongPluginName  after physicsWriteback, aVeryLongPluginName.first, before aVeryLongPluginName.last\n" +
      "preRender   3  aVeryLongPluginName.last                      aVeryLongPluginName\n",
  );
});

Deno.test("describeSchedule of an empty schedule is the header line", () => {
  assertEquals(
    describeSchedule([]),
    "phase       #  system               plugin     after / before\n",
  );
});

Deno.test("ties go to registration order: Plugin order, then key insertion order", () => {
  const first = definePlugin({ name: "first", systems: { b: noop, a: noop } });
  const second = definePlugin({ name: "second", systems: { c: noop } });
  assertEquals(namesOf([second, first], "tick"), ["second.c", "first.b", "first.a"]);
  assertEquals(namesOf([first, second], "tick"), ["first.b", "first.a", "second.c"]);
});

Deno.test("after and before move Systems against registration order", () => {
  const plugin = definePlugin({
    name: "order",
    systems: {
      last: defineSystem({ after: ["middle"], run: noop }),
      middle: defineSystem({ after: ["order.first"], run: noop }),
      first: noop,
      early: defineSystem({ before: ["first"], run: noop }),
    },
  });
  assertEquals(namesOf([plugin], "tick"), [
    "order.early",
    "order.first",
    "order.middle",
    "order.last",
  ]);
});

Deno.test("a label orders against all its members in the same phase", () => {
  const physics = definePlugin({
    name: "physics",
    systems: {
      step: defineSystem({ labels: ["physics"], run: noop }),
      contacts: defineSystem({ labels: ["physics"], after: ["step"], run: noop }),
      writeback: defineSystem({ phase: "postTick", labels: ["physics"], run: noop }),
    },
  });
  const game = definePlugin({
    name: "game",
    systems: {
      react: defineSystem({ after: ["physics"], run: noop }),
      steer: defineSystem({ before: ["physics"], run: noop }),
    },
  });
  // game registers first, so without the label it would run first.
  assertEquals(namesOf([game, physics], "tick"), [
    "game.steer",
    "physics.step",
    "physics.contacts",
    "game.react",
  ]);
  // The postTick member of the label is not pulled into tick (no TAE1103 for labels).
  assertEquals(namesOf([game, physics], "postTick"), ["physics.writeback"]);
});

Deno.test("a member of a label may order against that label without a self edge", () => {
  const plugin = definePlugin({
    name: "net",
    systems: {
      receive: defineSystem({ labels: ["netReceive"], run: noop }),
      apply: defineSystem({ labels: ["netReceive"], after: ["netReceive"], run: noop }),
    },
  });
  assertEquals(namesOf([plugin], "tick"), ["net.receive", "net.apply"]);
});

Deno.test("phaseEnd members run after every other System of their phase, in any Plugin order", () => {
  const render = definePlugin({
    name: "render",
    systems: {
      snapshot: defineSystem({ phase: "postTick", labels: ["phaseEnd"], run: noop }),
    },
  });
  const game = definePlugin({
    name: "game",
    systems: {
      settle: defineSystem({ phase: "postTick", run: noop }),
      late: defineSystem({
        phase: "postTick",
        labels: ["phaseEnd"],
        after: ["render.snapshot"],
        run: noop,
      }),
      move: defineSystem({ run: noop }),
    },
  });
  assertEquals(namesOf([animation, render, game], "postTick"), [
    "animation.tweens",
    "game.settle",
    "render.snapshot",
    "game.late",
  ]);
  assertEquals(namesOf([animation, render, game], "tick"), ["game.move"], "other phases unchanged");
  // The table prints only the declared references.
  const row = schedule(animation, render, game).rows.find((r) => r.system === "game.settle");
  assertEquals([row?.after, row?.before], [[], []]);
});

Deno.test("a non-member ordered after a phaseEnd member is a cycle (TAE1101)", () => {
  const plugin = definePlugin({
    name: "render",
    systems: {
      snapshot: defineSystem({ phase: "postTick", labels: ["phaseEnd"], run: noop }),
      after: defineSystem({ phase: "postTick", after: ["snapshot"], run: noop }),
    },
  });
  assert(isToyArtError(assertThrows(() => schedule(plugin)), "TAE1101"));
});

Deno.test("reserved labels may be referenced before any System declares them", () => {
  const plugin = definePlugin({
    name: "anim",
    systems: {
      tweens: defineSystem({ phase: "postTick", after: ["physicsWriteback"], run: noop }),
    },
  });
  const resolved = schedule(plugin);
  assertEquals(resolved.byPhase.postTick.map((system) => system.name), ["anim.tweens"]);
  assertEquals(resolved.rows[0].after, ["physicsWriteback"]);
});

Deno.test("an unknown order reference throws TAE1102 with did-you-mean", () => {
  const plugin = definePlugin({
    name: "hello",
    systems: { move: noop, bump: defineSystem({ after: ["mvoe"], run: noop }) },
  });
  const error = assertThrows(() => schedule(plugin), ToyArtError);
  assert(isToyArtError(error, "TAE1102"));
  assertEquals(error.details.system, "hello.bump");
  assertEquals(error.details.reference, "mvoe");
  assert(error.why.includes('Did you mean "move"?'), error.why);
});

Deno.test("a dotted reference that is no full System name throws TAE1102", () => {
  const plugin = definePlugin({
    name: "hello",
    systems: { bump: defineSystem({ before: ["animation.tweens"], run: noop }) },
  });
  assert(isToyArtError(assertThrows(() => schedule(plugin)), "TAE1102"));
});

Deno.test("a short name of another Plugin's System is not resolved (TAE1102)", () => {
  const other = definePlugin({ name: "other", systems: { move: noop } });
  const plugin = definePlugin({
    name: "hello",
    systems: { bump: defineSystem({ after: ["move"], run: noop }) },
  });
  assert(isToyArtError(assertThrows(() => schedule(other, plugin)), "TAE1102"));
});

Deno.test("a reference to a System in another phase throws TAE1103", () => {
  const byFullName = definePlugin({
    name: "hello",
    systems: {
      draw: defineSystem({ phase: "render", run: noop }),
      move: defineSystem({ after: ["hello.draw"], run: noop }),
    },
  });
  const error = assertThrows(() => schedule(byFullName), ToyArtError);
  assert(isToyArtError(error, "TAE1103"));
  assertEquals(error.details.system, "hello.move");
  assertEquals(error.details.referencePhase, "render");

  const byShortName = definePlugin({
    name: "hello",
    systems: {
      draw: defineSystem({ phase: "render", run: noop }),
      move: defineSystem({ before: ["draw"], run: noop }),
    },
  });
  assert(isToyArtError(assertThrows(() => schedule(byShortName)), "TAE1103"));
});

Deno.test("a cycle throws TAE1101 listing the cycle in execution order", () => {
  const plugin = definePlugin({
    name: "loop",
    systems: {
      a: defineSystem({ after: ["c"], run: noop }),
      b: defineSystem({ after: ["a"], run: noop }),
      c: defineSystem({ after: ["b"], run: noop }),
      free: noop,
    },
  });
  const error = assertThrows(() => schedule(plugin), ToyArtError);
  assert(isToyArtError(error, "TAE1101"));
  assertEquals(error.details.phase, "tick");
  assertEquals(error.details.cycle, ["loop.a", "loop.b", "loop.c", "loop.a"]);
  assert(error.message.includes("loop.a -> loop.b -> loop.c -> loop.a"), error.message);
});

Deno.test("a System ordered against itself by name is a cycle (TAE1101)", () => {
  const plugin = definePlugin({
    name: "loop",
    systems: { a: defineSystem({ after: ["a"], run: noop }) },
  });
  const error = assertThrows(() => schedule(plugin), ToyArtError);
  assert(isToyArtError(error, "TAE1101"));
  assertEquals(error.details.cycle, ["loop.a", "loop.a"]);
});

Deno.test("order is the phases in PHASES order, each in resolved order", () => {
  const plugin = definePlugin({
    name: "all",
    systems: {
      ui: defineSystem({ phase: "postRender", run: noop }),
      draw: defineSystem({ phase: "render", run: noop }),
      sync: defineSystem({ phase: "preRender", run: noop }),
      late: defineSystem({ phase: "postTick", run: noop }),
      play: noop,
      receive: defineSystem({ phase: "preTick", run: noop }),
      poll: defineSystem({ phase: "input", run: noop }),
    },
  });
  assertEquals(schedule(plugin).order.map((system) => system.key), [
    "poll",
    "receive",
    "play",
    "late",
    "sync",
    "draw",
    "ui",
  ]);
});
