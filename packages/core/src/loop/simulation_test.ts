import {
  assert,
  assertAlmostEquals,
  assertEquals,
  assertStrictEquals,
  assertThrows,
} from "@std/assert";
import { type ComponentData, defineComponent } from "../ecs/component.ts";
import { field } from "../ecs/schema.ts";
import { isToyArtError, type ToyArtError } from "../errors/toyart_error.ts";
import { captureLogs } from "../log/logger.ts";
import { deriveSeed } from "../random/derive_seed.ts";
import type { Phase } from "../schedule/phase.ts";
import { definePlugin, type Plugin } from "../schedule/plugin.ts";
import type { Registry } from "../schedule/registry.ts";
import { defineSystem } from "../schedule/system.ts";
import { createSimulation, type SimulationOptions } from "./simulation.ts";
import type { FrameTime, TickTime } from "./time.ts";

const LoopCounter = defineComponent("loopTestCounter", {
  doc: "Test-only counter.",
  fields: { count: field.integer() },
});
declare module "../../mod.ts" {
  interface ComponentTypes {
    loopTestCounter: ComponentData<typeof LoopCounter>;
  }
}

/** A Plugin with one System per phase that appends "<phase>" (Tick phases: "<phase>:<tick>") to `log`. */
function tracer(log: string[]): Plugin {
  const frame = (phase: Phase) =>
    defineSystem({ phase, run: (_world, ctx) => void log.push(`${ctx.phase}`) });
  const tick = (phase: "preTick" | "tick" | "postTick") =>
    defineSystem({ phase, run: (_world, ctx) => void log.push(`${phase}:${ctx.time.tick}`) });
  return definePlugin({
    name: "tracer",
    systems: {
      input: frame("input"),
      preTick: tick("preTick"),
      tick: tick("tick"),
      postTick: tick("postTick"),
      preRender: frame("preRender"),
      render: frame("render"),
      postRender: frame("postRender"),
    },
  });
}

/** A Simulation plus the number of Ticks its single counting System saw. */
function counting(options: SimulationOptions = {}) {
  let ticks = 0;
  const counter = definePlugin({ name: "counter", systems: { count: () => void ticks++ } });
  const simulation = createSimulation({
    ...options,
    plugins: [counter, ...(options.plugins ?? [])],
  });
  return { simulation, ticks: () => ticks };
}

function assertCode(error: unknown, code: `TAE${number}`): asserts error is ToyArtError {
  assert(isToyArtError(error, code), `expected ${code}, got ${String(error)}`);
}

// --- Frame algorithm (CORE-05) --------------------------------------------------------------

Deno.test("advance runs input, the due Ticks (each preTick, tick, postTick) and the frame phases", () => {
  const log: string[] = [];
  const simulation = createSimulation({ plugins: [tracer(log)] });
  simulation.advance(2 / 60);
  assertEquals(log, [
    "input",
    "preTick:0",
    "tick:0",
    "postTick:0",
    "preTick:1",
    "tick:1",
    "postTick:1",
    "preRender",
    "render",
    "postRender",
  ]);
});

Deno.test("sixty Frames of 1/60 s run exactly sixty Ticks (float error absorbed)", () => {
  const { simulation, ticks } = counting();
  for (let i = 0; i < 60; i++) {
    assertEquals(simulation.advance(1 / 60).ticksRun, 1);
  }
  assertEquals(ticks(), 60);
  assertEquals(simulation.time.tick, 60);
  assertEquals(simulation.time.frame, 60);
});

Deno.test("short Frames accumulate, and alpha is the leftover fraction of a Tick", () => {
  const { simulation, ticks } = counting();
  assertEquals(simulation.advance(1 / 240).ticksRun, 0);
  assertAlmostEquals(simulation.time.alpha, 0.25, 1e-9);
  assertEquals(simulation.advance(1 / 240).ticksRun, 0);
  assertAlmostEquals(simulation.time.alpha, 0.5, 1e-9);
  assertEquals(simulation.advance(1 / 120).ticksRun, 1);
  assert(simulation.time.alpha < 1e-6);
  assertEquals(ticks(), 1);
});

Deno.test("max 5 catch-up Ticks: advance(0.25) runs 5 Ticks, drops 10 and logs TAE1105 once", () => {
  const logs = captureLogs();
  try {
    const { simulation, ticks } = counting();
    const report = simulation.advance(0.25);
    assertEquals([report.ticksRun, report.ticksDropped], [5, 10]);
    assertEquals(ticks(), 5);
    assertEquals(simulation.time.droppedTicks, 10);
    assertEquals(simulation.time.tick, 5);
    simulation.advance(0.25); // within a second: no second warning
    assertEquals(simulation.time.droppedTicks, 20);
    const warnings = logs.records.filter((record) => record.code === "TAE1105");
    assertEquals(warnings.length, 1);
    assertEquals(warnings[0].level, "warn");
  } finally {
    logs.dispose();
  }
});

Deno.test("maxCatchUpTicks is configurable", () => {
  const { simulation } = counting({ maxCatchUpTicks: 2 });
  const logs = captureLogs();
  try {
    const report = simulation.advance(5 / 60);
    assertEquals([report.ticksRun, report.ticksDropped], [2, 3]);
  } finally {
    logs.dispose();
  }
});

Deno.test("the FrameReport is one reused object", () => {
  const { simulation } = counting();
  const first = simulation.advance(1 / 60);
  const second = simulation.advance(0);
  assertStrictEquals(first, second);
  assertEquals(second.ticksRun, 0);
});

Deno.test("non-finite, zero or negative real deltas count as 0", () => {
  const { simulation, ticks } = counting();
  for (const delta of [Number.NaN, -1, 0, Number.POSITIVE_INFINITY]) {
    assertEquals(simulation.advance(delta).ticksRun, 0);
    assertEquals(simulation.time.realDelta, 0);
  }
  assertEquals(ticks(), 0);
  assertEquals(simulation.time.frame, 4);
});

// --- Time scale and pause (CORE-06) ---------------------------------------------------------

Deno.test("time scale 0 runs no Ticks; 4 runs four times as many", () => {
  const zero = counting();
  zero.simulation.time.setScale(0);
  for (let i = 0; i < 10; i++) zero.simulation.advance(1 / 60);
  assertEquals(zero.ticks(), 0);
  assertEquals(zero.simulation.time.delta, 0);

  const fast = counting();
  fast.simulation.time.setScale(4);
  for (let i = 0; i < 10; i++) fast.simulation.advance(1 / 60);
  assertEquals(fast.ticks(), 40);
  assertAlmostEquals(fast.simulation.time.delta, 4 / 60, 1e-12);
});

Deno.test("setScale outside 0..4 or NaN throws TAE1106", () => {
  const { simulation } = counting();
  for (const scale of [4.01, -0.1, Number.NaN]) {
    assertCode(assertThrows(() => simulation.time.setScale(scale)), "TAE1106");
  }
  assertEquals(simulation.time.scale, 1);
});

Deno.test("a scale change made during a Frame applies from the next Frame", () => {
  let ticks = 0;
  const plugin = definePlugin({
    name: "scaler",
    systems: {
      // Runs before this Frame accumulates time, yet must not affect this Frame.
      speedUp: defineSystem({ phase: "input", run: (world) => world.resource("time").setScale(2) }),
      count: () => void ticks++,
    },
  });
  const simulation = createSimulation({ plugins: [plugin] });
  simulation.advance(1 / 60);
  assertEquals(ticks, 1);
  simulation.advance(1 / 60);
  assertEquals(ticks, 3);
});

Deno.test("paused Frames run input and frame phases but no Ticks; resume continues", () => {
  const log: string[] = [];
  const simulation = createSimulation({ plugins: [tracer(log)] });
  simulation.time.pause();
  simulation.advance(1);
  assertEquals(log, ["input", "preRender", "render", "postRender"]);
  assertEquals(simulation.time.delta, 0);
  assertEquals(simulation.time.realDelta, 1);
  assertEquals(simulation.time.paused, true);
  simulation.time.resume();
  log.length = 0;
  simulation.advance(1 / 60);
  assertEquals(log.filter((entry) => entry.startsWith("tick")), ["tick:0"]);
});

Deno.test("time.pause() from a tick System ends that Frame's catch-up after the current Tick", () => {
  const log: string[] = [];
  const pauser = definePlugin({
    name: "pauser",
    systems: {
      pauseAtTick1: defineSystem({
        phase: "tick",
        run: (world, ctx) => {
          if (ctx.time.tick === 1) world.resource("time").pause();
        },
      }),
    },
  });
  const simulation = createSimulation({ plugins: [tracer(log), pauser] });
  const report = simulation.advance(5 / 60);
  assertEquals(report.ticksRun, 2);
  assertEquals(simulation.time.tick, 2);
  assertEquals(log.filter((entry) => entry.startsWith("postTick")), ["postTick:0", "postTick:1"]);
  assertEquals(log.at(-1), "postRender", "frame phases still run");
  simulation.time.resume();
  assertEquals(simulation.advance(1 / 60).ticksRun, 1, "discarded Ticks do not run on resume");
});

// --- Stepping contract ----------------------------------------------------------------------

Deno.test("step(1) runs input once, one Tick and the frame phases once with alpha 1", () => {
  const log: string[] = [];
  let alphaInRender = -1;
  const probe = definePlugin({
    name: "probe",
    systems: {
      alpha: defineSystem({
        phase: "render",
        run: (_world, ctx) => void (alphaInRender = ctx.time.alpha),
      }),
    },
  });
  const simulation = createSimulation({ plugins: [tracer(log), probe] });
  simulation.advance(1 / 120); // leaves half a Tick in the accumulator
  log.length = 0;
  simulation.step(1);
  assertEquals(log, [
    "input",
    "preTick:0",
    "tick:0",
    "postTick:0",
    "preRender",
    "render",
    "postRender",
  ]);
  assertEquals(alphaInRender, 1);
  assertEquals(simulation.time.alpha, 1);
  // The accumulator was reset: the next half-Tick Frame runs no Tick.
  assertEquals(simulation.advance(1 / 120).ticksRun, 0);
});

Deno.test("step(n) runs exactly n Ticks, works paused and at scale 0, and keeps paused", () => {
  const { simulation, ticks } = counting();
  simulation.time.pause();
  simulation.time.setScale(0);
  simulation.step(60);
  assertEquals(ticks(), 60);
  assertEquals(simulation.time.tick, 60);
  assertEquals(simulation.time.frame, 1);
  assertEquals(simulation.time.paused, true);
  assertAlmostEquals(simulation.time.delta, 1, 1e-12);
  assertEquals(simulation.time.realDelta, 0);
  simulation.step(); // default 1
  assertEquals(ticks(), 61);
});

Deno.test("step(0) runs input and the frame phases only", () => {
  const log: string[] = [];
  const simulation = createSimulation({ plugins: [tracer(log)] });
  simulation.step(0);
  assertEquals(log, ["input", "preRender", "render", "postRender"]);
  assertEquals(simulation.time.tick, 0);
});

Deno.test("step with a count that is not a non-negative safe integer throws TAE1104", () => {
  const { simulation, ticks } = counting();
  for (const count of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) {
    assertCode(assertThrows(() => simulation.step(count)), "TAE1104");
  }
  assertEquals(ticks(), 0);
  assertEquals(simulation.time.frame, 0);
});

Deno.test("step, advance and world.flush inside a phase throw TAE1110", () => {
  const attempts: Record<string, unknown> = {};
  const holder: { step?: () => void; advance?: () => void } = {};
  const plugin = definePlugin({
    name: "reentrant",
    systems: {
      call: (world) => {
        for (
          const [name, call] of Object.entries({
            step: () => holder.step!(),
            advance: () => holder.advance!(),
            flush: () => world.flush(),
          })
        ) {
          try {
            call();
          } catch (error) {
            attempts[name] = error;
          }
        }
      },
    },
  });
  const simulation = createSimulation({ plugins: [plugin] });
  holder.step = () => simulation.step(1);
  holder.advance = () => simulation.advance(1);
  simulation.step(1);
  for (const name of ["step", "advance", "flush"]) assertCode(attempts[name], "TAE1110");
  assertEquals(simulation.time.tick, 1);
});

// --- System context --------------------------------------------------------------------------

Deno.test("ctx carries name, phase, typed time, dt, random, logger and debug draw", () => {
  const seen: Record<string, unknown> = {};
  const plugin = definePlugin({
    name: "ctxProbe",
    systems: {
      play: defineSystem({
        run: (_world, ctx) => {
          const time: TickTime = ctx.time;
          seen.tick = { name: ctx.name, phase: ctx.phase, dt: ctx.dt, tick: time.tick };
          seen.tickElapsed = time.elapsed;
          seen.random = ctx.random.seed;
          seen.log = ctx.log.category;
        },
      }),
      draw: defineSystem({
        phase: "render",
        run: (world, ctx) => {
          const time: FrameTime = ctx.time;
          seen.frame = { dt: ctx.dt, alpha: time.alpha, frame: time.frame, tick: time.tick };
          seen.debugIsResource = ctx.debug === world.resource("debugDraw");
        },
      }),
    },
  });
  const simulation = createSimulation({ seed: 42, plugins: [plugin] });
  simulation.advance(2.5 / 60);
  assertEquals(seen.tick, { name: "ctxProbe.play", phase: "tick", dt: 1 / 60, tick: 1 });
  assertEquals(seen.tickElapsed, 1 / 60);
  assertEquals(seen.random, deriveSeed(42, "system", "ctxProbe.play"));
  assertEquals(seen.log, "ctxProbe");
  const frame = seen.frame as { dt: number; alpha: number; frame: number; tick: number };
  assertAlmostEquals(frame.dt, 2.5 / 60, 1e-12);
  assertAlmostEquals(frame.alpha, 0.5, 1e-9);
  assertEquals([frame.frame, frame.tick], [1, 2]);
  assertEquals(seen.debugIsResource, true);
});

Deno.test("frame-phase dt is the scaled Frame delta, 0 while paused", () => {
  const dts: number[] = [];
  const plugin = definePlugin({
    name: "dtProbe",
    systems: {
      draw: defineSystem({ phase: "preRender", run: (_w, ctx) => void dts.push(ctx.dt) }),
    },
  });
  const simulation = createSimulation({ plugins: [plugin] });
  simulation.time.setScale(0.5);
  simulation.advance(0.1);
  simulation.time.pause();
  simulation.advance(0.1);
  simulation.step(3);
  assertAlmostEquals(dts[0], 0.05, 1e-12);
  assertEquals(dts[1], 0);
  assertAlmostEquals(dts[2], 3 / 60, 1e-12);
});

Deno.test("declared queries resolve once to the World's cached Query objects", () => {
  let seenQuery: unknown;
  const plugin = definePlugin({
    name: "queryProbe",
    components: [LoopCounter],
    systems: {
      count: defineSystem({
        queries: { counters: { with: ["loopTestCounter"] } },
        run: (_world, { queries }) => {
          seenQuery = queries.counters;
          for (const entity of queries.counters) entity.loopTestCounter.count++;
        },
      }),
    },
  });
  const simulation = createSimulation({ plugins: [plugin] });
  const entity = simulation.world.spawn({ loopTestCounter: {} });
  simulation.step(3);
  assertEquals(entity.loopTestCounter.count, 3);
  assertStrictEquals(seenQuery, simulation.world.query({ with: ["loopTestCounter"] }));
});

Deno.test("the World flushes after every phase run, so a preTick spawn is live in tick", () => {
  const seenInTick: number[] = [];
  const plugin = definePlugin({
    name: "flushProbe",
    components: [LoopCounter],
    systems: {
      spawn: defineSystem({
        phase: "preTick",
        run: (world) => void world.spawn({ loopTestCounter: {} }),
      }),
      look: defineSystem({
        queries: { counters: { with: ["loopTestCounter"] } },
        run: (_world, { queries }) => void seenInTick.push(queries.counters.size),
      }),
    },
  });
  const simulation = createSimulation({ plugins: [plugin] });
  simulation.step(2);
  assertEquals(seenInTick, [1, 2]);
  assertEquals(simulation.world.phase, null);
});

// --- System error policy ----------------------------------------------------------------------

/** A Plugin whose `fail` System throws in `phase`; `after` runs later in the same phase. */
function failing(phase: Phase, ran: string[]): Plugin {
  return definePlugin({
    name: "faulty",
    components: [LoopCounter],
    systems: {
      spawn: defineSystem({ phase, run: (world) => void world.spawn({ loopTestCounter: {} }) }),
      fail: defineSystem({
        phase,
        run: () => {
          throw new Error("boom");
        },
      }),
      after: defineSystem({ phase, run: () => void ran.push("after") }),
    },
  });
}

Deno.test('onSystemError "throw" (default) throws TAE1107 after flushing the phase', () => {
  const ran: string[] = [];
  const simulation = createSimulation({ plugins: [failing("tick", ran)] });
  const error = assertThrows(() => simulation.step(1));
  assertCode(error, "TAE1107");
  assertEquals(error.details.system, "faulty.fail");
  assertEquals(error.details.phase, "tick");
  assertEquals(error.details.tick, 0);
  assertEquals((error.cause as Error).message, "boom");
  assertEquals(ran, []); // the rest of the phase does not run
  assertEquals(simulation.world.size, 1); // but the phase's queue was flushed
  assertEquals(simulation.world.phase, null);
  // The Simulation stays usable.
  assertThrows(() => simulation.step(1));
  assertEquals(simulation.world.size, 2);
});

Deno.test('onSystemError "pause" logs once, disables the System, pauses and ends the catch-up', () => {
  const logs = captureLogs();
  try {
    const ran: string[] = [];
    const simulation = createSimulation({
      onSystemError: "pause",
      plugins: [failing("tick", ran)],
    });
    const report = simulation.advance(3 / 60);
    // The rest of the failing Tick runs; the Frame's remaining catch-up Ticks do not.
    assertEquals(report.ticksRun, 1);
    assertEquals(report.ticksDropped, 0);
    assertEquals(ran, ["after"]);
    assertEquals(simulation.time.tick, 1);
    assertEquals(simulation.time.paused, true);
    const fail = simulation.registry.systems().find((system) => system.name === "faulty.fail");
    assertEquals(fail?.enabled, false);
    assertEquals(logs.records.filter((record) => record.code === "TAE1107").length, 1);
    assertEquals(simulation.advance(1 / 60).ticksRun, 0);

    simulation.setSystemEnabled("faulty.fail", true);
    simulation.time.resume();
    simulation.step(1);
    assertEquals(logs.records.filter((record) => record.code === "TAE1107").length, 2);
  } finally {
    logs.dispose();
  }
});

Deno.test('onSystemError "log" logs at most once per second per System and changes nothing', () => {
  const logs = captureLogs();
  try {
    const ran: string[] = [];
    const simulation = createSimulation({
      onSystemError: "log",
      plugins: [failing("render", ran)],
    });
    simulation.step(1);
    simulation.step(1);
    simulation.step(1);
    assertEquals(ran.length, 3);
    assertEquals(simulation.time.paused, false);
    assertEquals(logs.records.filter((record) => record.code === "TAE1107").length, 1);
    assertEquals(simulation.registry.systems().every((system) => system.enabled), true);
  } finally {
    logs.dispose();
  }
});

// --- Options, schedule, enabling, disposal ------------------------------------------------------

Deno.test("invalid options throw one TAE1112 listing every problem", () => {
  const error = assertThrows(() =>
    createSimulation({
      seed: Number.NaN,
      tickRate: 0,
      maxCatchUpTicks: 61,
      maxEventBacklog: 1.5,
      onSystemError: "ignore" as "log",
    })
  );
  assertCode(error, "TAE1112");
  assertEquals(error.problems.map((problem) => problem.path), [
    "seed",
    "tickRate",
    "maxCatchUpTicks",
    "maxEventBacklog",
    "onSystemError",
  ]);
  for (
    const options of [
      { tickRate: Number.POSITIVE_INFINITY },
      { tickRate: -60 },
      { maxCatchUpTicks: 0 },
      { maxCatchUpTicks: 2.5 },
      { maxEventBacklog: 0 },
    ]
  ) {
    assertCode(assertThrows(() => createSimulation(options)), "TAE1112");
  }
});

Deno.test("defaults: Seed 1, 60 Hz, scale 1, not paused, game random from deriveSeed(seed, game)", () => {
  const simulation = createSimulation();
  assertEquals(simulation.world.seed, 1);
  assertEquals(simulation.time.tickRate, 60);
  assertEquals(simulation.time.fixedDelta, 1 / 60);
  assertEquals(simulation.time.scale, 1);
  assertEquals(simulation.time.paused, false);
  assertEquals(simulation.random.seed, deriveSeed(1, "game"));
  assertEquals(createSimulation({ tickRate: 30 }).time.fixedDelta, 1 / 30);
});

Deno.test("describeSchedule lists core.hierarchy and every registered System", () => {
  const plugin = definePlugin({
    name: "hello",
    systems: {
      move: () => {},
      tidy: defineSystem({ phase: "postTick", after: ["transformHierarchy"], run: () => {} }),
    },
  });
  assertEquals(
    createSimulation({ plugins: [plugin] }).describeSchedule(),
    "phase       #  system               plugin     after / before\n" +
      "tick        1  hello.move           hello\n" +
      "postTick    1  core.hierarchy       core\n" +
      "postTick    2  hello.tidy           hello      after transformHierarchy\n",
  );
});

Deno.test("setSystemEnabled toggles a System; an unknown name throws TAE1113 with did-you-mean", () => {
  const { simulation, ticks } = counting();
  simulation.setSystemEnabled("counter.count", false);
  simulation.step(2);
  assertEquals(ticks(), 0);
  assertEquals(
    simulation.registry.systems().find((system) => system.name === "counter.count")?.enabled,
    false,
  );
  simulation.setSystemEnabled("counter.count", true);
  simulation.step(2);
  assertEquals(ticks(), 2);
  const error = assertThrows(() => simulation.setSystemEnabled("counter.cont", false));
  assertCode(error, "TAE1113");
  assert(error.why.includes('"counter.count"'), error.why);
});

Deno.test("the registry is frozen once createSimulation returns (TAE1203)", () => {
  const simulation = createSimulation();
  const registry = simulation.registry as Registry;
  assertCode(assertThrows(() => registry.register(definePlugin({ name: "late" }))), "TAE1203");
});

Deno.test("after dispose every method throws TAE1111", () => {
  const simulation = createSimulation();
  simulation.dispose();
  for (
    const call of [
      () => simulation.step(1),
      () => simulation.advance(1 / 60),
      () => simulation.describeSchedule(),
      () => simulation.setSystemEnabled("core.hierarchy", false),
      () => simulation.dispose(),
    ]
  ) {
    assertCode(assertThrows(call), "TAE1111");
  }
});

// --- Core Resources ------------------------------------------------------------------------------

Deno.test("the core Resources: time is simulation.time, debugDraw is ctx.debug, floatingOrigin is zero", () => {
  const simulation = createSimulation();
  assertStrictEquals(simulation.world.resource("time"), simulation.time);
  assertEquals(simulation.world.resource("debugDraw").enabled, false);
  assertEquals(simulation.world.resource("floatingOrigin"), {
    position: { x: 0, y: 0, z: 0 },
    version: 0,
  });
  assertEquals(createSimulation({ debugDraw: true }).world.resource("debugDraw").enabled, true);
  // Each Simulation has its own clock.
  assert(createSimulation().time !== simulation.time);
});
