/**
 * ANI-01 behaviour through a real Simulation: progression, delay, `by`, yoyo, repeat, forever,
 * the tweenFinished event, cancel, TAE5001/5002/5003, sequences and the ordering before
 * core.hierarchy.
 */

import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import {
  captureLogs,
  type ComponentData,
  createSimulation,
  defineComponent,
  definePlugin,
  defineSystem,
  type Entity,
  field,
  isToyArtError,
  type Plugin,
  type Simulation,
} from "@toyart/core";
import { animationPlugin } from "./animation_plugin.ts";
import { cancelTweens, tween, tweenSequence } from "./tween.ts";

/** A Game Component with a tweenable number and a few fields that must be rejected. */
const AnimationTestProbe = defineComponent("animationTestProbe", {
  doc: "Test-only Component for the animation tests.",
  fields: {
    speed: field.number(),
    count: field.integer(),
    at: field.tick(),
    offset: field.object({ scale: field.vec3({ default: { x: 1, y: 1, z: 1 } }) }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    animationTestProbe: ComponentData<typeof AnimationTestProbe>;
  }
}

const testPlugin = definePlugin({
  name: "animationTest",
  doc: "Registers the animation test Component.",
  components: [AnimationTestProbe],
});

function simulation(...plugins: Plugin[]): Simulation {
  return createSimulation({ plugins: [animationPlugin, testPlugin, ...plugins] });
}

/** Spawn an Entity with a transform at x and a probe with `speed`. */
function spawnToy(sim: Simulation, x = 0, speed = 0) {
  return sim.world.spawn({
    transform: { position: { x, y: 0, z: 0 } },
    animationTestProbe: { speed },
  });
}

/** Run `ticks` single steps and record transform.position.x after each. */
function sample(
  sim: Simulation,
  entity: Entity & { transform: { position: { x: number } } },
  ticks: number,
) {
  const values: number[] = [];
  for (let i = 0; i < ticks; i++) {
    sim.step(1);
    values.push(entity.transform.position.x);
  }
  return values;
}

function assertCode(fn: () => unknown, code: `TAE${number}`) {
  const error = assertThrows(fn);
  assert(isToyArtError(error, code), `expected ${code}, got ${String(error)}`);
  return error;
}

Deno.test("a 1 s linear tween progresses 1/60 per Tick and lands exactly on `to` after 60 Ticks", () => {
  const sim = simulation();
  const toy = spawnToy(sim);
  const finished = sim.world.events.reader("tweenFinished");
  const id = tween(sim.world, toy, "transform.position.x", { to: 60, duration: 1, ease: "linear" });
  assertEquals(id, 1);

  const values = sample(sim, toy, 60);
  for (let tick = 1; tick < 60; tick++) {
    assertAlmostEquals(values[tick - 1], tick, 1e-9, `after ${tick} Ticks`);
  }
  assertEquals(values[59], 60, "exact end value");
  assertEquals(finished.read(), [{ entity: toy.id, id, path: "transform.position.x", tag: "" }]);
  // The Component stays (empty list) to avoid structural churn.
  assertEquals(sim.world.has(toy, "tweens"), true);
  assertEquals(sim.world.get(toy.id)?.tweens?.list, []);

  sim.step(10);
  assertEquals(toy.transform.position.x, 60);
  assertEquals(finished.read(), []);
  sim.dispose();
});

Deno.test("the default ease is easeInOutSine and `from` defaults to the value when the tween starts", () => {
  const sim = simulation();
  const toy = spawnToy(sim, 4);
  tween(sim.world, toy, "transform.position.x", { to: 8, duration: 1 });
  sim.step(30);
  assertAlmostEquals(toy.transform.position.x, 6, 1e-9); // easeInOutSine(0.5) = 0.5
  sim.step(15);
  assertAlmostEquals(toy.transform.position.x, 4 + 4 * (1 - Math.cos(Math.PI * 0.75)) / 2, 1e-9);
  sim.dispose();
});

Deno.test("delay: nothing is written until it passes; `from` is captured when the tween starts", () => {
  const sim = simulation();
  const toy = spawnToy(sim, 1);
  tween(sim.world, toy, "transform.position.x", {
    to: 11,
    duration: 0.5,
    delay: 0.5,
    ease: "linear",
  });
  sim.step(20);
  assertEquals(toy.transform.position.x, 1, "untouched during the delay");
  toy.transform.position.x = 3; // moved by gameplay during the delay
  sim.step(10);
  assertAlmostEquals(toy.transform.position.x, 3, 1e-9, "starts from the value at the start");
  sim.step(15);
  assertAlmostEquals(toy.transform.position.x, 7, 1e-9, "halfway");
  sim.step(15);
  assertEquals(toy.transform.position.x, 11);
  sim.dispose();
});

Deno.test("given `from`: written from the first update past the delay", () => {
  const sim = simulation();
  const toy = spawnToy(sim, 5);
  tween(sim.world, toy, "transform.position.x", {
    from: 0.7,
    to: 1,
    duration: 0.25,
    delay: 0.1,
    ease: "easeOutBack",
  });
  sim.step(5);
  assertEquals(toy.transform.position.x, 5, "delay: untouched");
  sim.step(1);
  assertAlmostEquals(toy.transform.position.x, 0.7, 1e-6, "starts at `from`");
  sim.step(15);
  assertEquals(toy.transform.position.x, 1);
  sim.dispose();
});

Deno.test("`by` is relative to the start value (current or given)", () => {
  const sim = simulation();
  const a = spawnToy(sim, 2);
  const b = spawnToy(sim, 2);
  tween(sim.world, a, "transform.position.x", { by: 3, duration: 0.5 });
  tween(sim.world, b, "transform.position.x", { from: 10, by: -4, duration: 0.5 });
  sim.step(30);
  assertEquals(a.transform.position.x, 5);
  assertEquals(b.transform.position.x, 6);
  sim.dispose();
});

Deno.test("yoyo with repeat 1 goes there and back and ends exactly at `from`", () => {
  const sim = simulation();
  const toy = spawnToy(sim);
  const finished = sim.world.events.reader("tweenFinished");
  tween(sim.world, toy, "transform.position.x", {
    to: 10,
    duration: 1,
    ease: "linear",
    yoyo: true,
    repeat: 1,
    tag: "hop",
  });
  const values = sample(sim, toy, 120);
  assertAlmostEquals(values[29], 5, 1e-9);
  assertAlmostEquals(values[59], 10, 1e-9);
  assertAlmostEquals(values[89], 5, 1e-9);
  assertEquals(values[119], 0);
  assertEquals(finished.read().map((e) => e.tag), ["hop"]);
  sim.dispose();
});

Deno.test("repeat replays the same from/to without accumulating, then finishes at `to`", () => {
  const sim = simulation();
  const toy = spawnToy(sim, 0);
  const finished = sim.world.events.reader("tweenFinished");
  tween(sim.world, toy, "transform.position.x", { by: 6, duration: 1, ease: "linear", repeat: 2 });
  const values = sample(sim, toy, 179);
  assertAlmostEquals(values[29], 3, 1e-9, "play 0");
  assertAlmostEquals(values[89], 3, 1e-9, "play 1 starts again from 0 (by is not re-applied)");
  assertAlmostEquals(values[149], 3, 1e-9, "play 2");
  assertEquals(finished.read().length, 0, "after 179 Ticks");
  sim.step(1);
  assertEquals(toy.transform.position.x, 6);
  assertEquals(finished.read().length, 1);
  sim.dispose();
});

Deno.test("repeat -1 runs forever and never emits tweenFinished", () => {
  const sim = simulation();
  const toy = spawnToy(sim);
  const finished = sim.world.events.reader("tweenFinished");
  tween(sim.world, toy, "transform.position.x", {
    to: 0.15,
    duration: 0.9,
    repeat: -1,
    yoyo: true,
  });
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < 6000; i++) {
    sim.step(1);
    min = Math.min(min, toy.transform.position.x);
    max = Math.max(max, toy.transform.position.x);
  }
  assertEquals(finished.read(), []);
  assertEquals(sim.world.get(toy.id)?.tweens?.list.length, 1);
  assert(min >= 0 && min < 1e-3, `min ${min}`);
  assert(max <= 0.15 && max > 0.15 - 1e-3, `max ${max}`);
  sim.dispose();
});

Deno.test("duration 0 writes the end value and finishes on the next update", () => {
  const sim = simulation();
  const toy = spawnToy(sim, 1);
  const finished = sim.world.events.reader("tweenFinished");
  tween(sim.world, toy, "transform.position.x", { to: 9, duration: 0 });
  assertEquals(toy.transform.position.x, 1, "nothing happens before animation.tweens runs");
  sim.step(1);
  assertEquals(toy.transform.position.x, 9);
  assertEquals(finished.read().length, 1);
  sim.dispose();
});

Deno.test("cancelTweens by tag, by id and all: values stay, no event", () => {
  const sim = simulation();
  const toy = spawnToy(sim);
  const finished = sim.world.events.reader("tweenFinished");
  const x = tween(sim.world, toy, "transform.position.x", { to: 10, duration: 1, tag: "move" });
  const y = tween(sim.world, toy, "transform.position.y", { to: 10, duration: 1, tag: "move" });
  const z = tween(sim.world, toy, "transform.position.z", { to: 10, duration: 1 });
  const speed = tween(sim.world, toy, "animationTestProbe.speed", { to: 10, duration: 1 });
  assertEquals([x, y, z, speed], [1, 2, 3, 4]);
  sim.step(30);

  const ids = () => sim.world.get(toy.id)!.tweens!.list.map((t) => t.id);
  cancelTweens(sim.world, toy, { tag: "move" });
  assertEquals(ids(), [z, speed]);
  cancelTweens(sim.world, toy, { id: z });
  assertEquals(ids(), [speed]);
  cancelTweens(sim.world, toy, { id: speed, tag: "other" });
  assertEquals(ids(), [speed], "both filters must match");
  const held = { ...toy.transform.position };
  cancelTweens(sim.world, toy);
  assertEquals(ids(), []);

  sim.step(60);
  assertEquals(toy.transform.position, held, "cancelled values stay where they are");
  assertEquals(finished.read(), []);
  // Ids stay unique per Entity after cancelling.
  assertEquals(tween(sim.world, toy, "transform.position.x", { to: 0, duration: 1 }), 5);
  // Cancelling on an Entity without tweens does nothing.
  cancelTweens(sim.world, spawnToy(sim));
  sim.dispose();
});

Deno.test("TAE5001: unknown, quaternion, integer and tick paths are rejected at tween()", () => {
  const sim = simulation();
  const toy = spawnToy(sim);
  for (
    const path of [
      "transform.rotation.x",
      "animationTestProbe.count",
      "animationTestProbe.at",
      "transfrom.position.x",
      "animationTestProbe.offset.scale",
    ]
  ) {
    assertCode(
      () => tween(sim.world, toy, path as "transform.position.x", { to: 1, duration: 1 }),
      "TAE5001",
    );
  }
  const error = assertCode(
    () =>
      tween(sim.world, toy, "transfrom.position.x" as "transform.position.x", {
        to: 1,
        duration: 1,
      }),
    "TAE5001",
  );
  assert(error.message.includes('Did you mean "transform"?'), error.message);
  assertEquals(sim.world.has(toy, "tweens"), false, "nothing was appended");
  // A nested object path into a Game Component works.
  tween(sim.world, toy, "animationTestProbe.offset.scale.y", { to: 2, duration: 0.5 });
  sim.step(30);
  assertEquals(toy.animationTestProbe.offset.scale.y, 2);
  sim.dispose();
});

Deno.test("TAE5003: invalid options list every problem", () => {
  const sim = simulation();
  const toy = spawnToy(sim);
  const bad = (options: Record<string, unknown>) =>
    assertCode(
      () => tween(sim.world, toy, "transform.position.x", options as never),
      "TAE5003",
    );
  bad({ to: 1, by: 1, duration: 1 });
  bad({ duration: 1 });
  bad({ to: 1, duration: -0.1 });
  bad({ to: 1, duration: Number.NaN });
  bad({ to: Number.POSITIVE_INFINITY, duration: 1 });
  bad({ to: 1, duration: 1, repeat: -2 });
  bad({ to: 1, duration: 1, repeat: 1.5 });
  bad({ to: 1, duration: 1, delay: -1 });
  bad({ to: 1, duration: 1, ease: "easeInQuadd" });
  bad({ to: 1, duration: 1, tag: "x".repeat(33) });
  bad({ to: 1, duration: 1, yoyo: "yes" });
  bad({ from: Number.NaN, to: 1, duration: 1 });

  const many = bad({ duration: -1, repeat: -2 });
  assertEquals(many.problems.map((p) => p.path), ["to/by", "duration", "repeat"]);
  assertEquals(sim.world.has(toy, "tweens"), false, "nothing was appended");
  sim.dispose();
});

Deno.test("TAE5003: more than 32 tweens on one Entity", () => {
  const sim = simulation();
  const toy = spawnToy(sim);
  for (let i = 0; i < 32; i++) {
    tween(sim.world, toy, "transform.position.x", { to: i, duration: 1 });
  }
  assertCode(
    () => tween(sim.world, toy, "transform.position.x", { to: 1, duration: 1 }),
    "TAE5003",
  );
  sim.dispose();
});

Deno.test("TAE5002: a missing target Component removes the tween and warns once per path", () => {
  const sim = simulation();
  const a = spawnToy(sim);
  const b = spawnToy(sim);
  tween(sim.world, a, "animationTestProbe.speed", { to: 1, duration: 1 });
  tween(sim.world, b, "animationTestProbe.speed", { to: 1, duration: 1 });
  tween(sim.world, a, "transform.position.x", { to: 1, duration: 1 });
  sim.world.remove(a, "animationTestProbe");
  sim.world.remove(b, "animationTestProbe");
  const logs = captureLogs();
  try {
    sim.step(1);
    sim.step(1);
  } finally {
    logs.dispose();
  }
  const warnings = logs.records.filter((r) => r.code === "TAE5002");
  assertEquals(warnings.length, 1);
  assertEquals(warnings[0].level, "warn");
  assertEquals(warnings[0].category, "animation");
  assertEquals(sim.world.get(a.id)!.tweens!.list.map((t) => t.path), ["transform.position.x"]);
  assertEquals(sim.world.get(b.id)!.tweens!.list, []);
  sim.dispose();
});

Deno.test("tween data written without tween(): an invalid path logs TAE5001 once and is dropped", () => {
  const sim = simulation();
  const toy = spawnToy(sim);
  sim.world.add(toy, "tweens", {
    list: [{
      id: 1,
      path: "transform.rotation.w",
      start: "current",
      from: 0,
      target: "absolute",
      to: 1,
      duration: 1,
      delay: 0,
      ease: "linear",
      repeat: 0,
      yoyo: false,
      elapsed: 0,
      started: false,
      tag: "",
    }],
    nextId: 2,
  });
  const logs = captureLogs();
  try {
    sim.step(1);
  } finally {
    logs.dispose();
  }
  assertEquals(logs.records.filter((r) => r.code === "TAE5001").length, 1);
  assertEquals(sim.world.get(toy.id)!.tweens!.list, []);
  sim.dispose();
});

Deno.test("several tween() calls inside one phase on an Entity without tweens all survive the flush", () => {
  const hopper = definePlugin({
    name: "animationTestHopper",
    doc: "Starts two tweens from a Tick System once.",
    systems: {
      start: defineSystem({
        queries: { probes: { with: ["animationTestProbe"] } },
        run(world, { queries, time }) {
          if (time.tick !== 0) return;
          for (const entity of queries.probes) {
            tween(world, entity, "animationTestProbe.speed", { to: 4, duration: 0.5 });
            tween(world, entity, "transform.position.y", { to: 2, duration: 0.5, tag: "up" });
          }
        },
      }),
    },
  });
  const sim = simulation(hopper);
  const toy = spawnToy(sim);
  sim.step(1);
  const list = sim.world.get(toy.id)!.tweens!.list;
  assertEquals(list.map((t) => [t.id, t.path]), [[1, "animationTestProbe.speed"], [
    2,
    "transform.position.y",
  ]]);
  // Added in `tick`, flushed before `postTick`: they already advanced one Tick.
  assert(toy.animationTestProbe.speed > 0);
  sim.step(29);
  assertEquals(toy.animationTestProbe.speed, 4);
  assertEquals(toy.transform.position.y, 2);
  sim.dispose();
});

Deno.test("cancelTweens cancels a tween queued on an Entity spawned earlier in the same phase", () => {
  let spawned: Entity | undefined;
  const spawner = definePlugin({
    name: "animationTestSpawner",
    doc: "Spawns an Entity, tweens it and cancels the tween in one Tick System run.",
    systems: {
      spawnAndCancel: defineSystem({
        run(world, { time }) {
          if (time.tick !== 0) return;
          spawned = world.spawn({ animationTestProbe: { speed: 0 } });
          tween(world, spawned, "animationTestProbe.speed", { to: 10, duration: 1 });
          cancelTweens(world, spawned);
        },
      }),
    },
  });
  const sim = simulation(spawner);
  sim.step(30);
  assert(spawned !== undefined);
  assertEquals(spawned.animationTestProbe?.speed, 0);
  assertEquals(sim.world.get(spawned.id)?.tweens?.list ?? [], []);
  sim.dispose();
});

Deno.test("cancelTweens inside a phase on a despawned Entity does nothing and does not throw", () => {
  const target: { dead?: Entity } = {};
  let cancelled = 0;
  const sim = simulation(definePlugin({
    name: "animationTestLateCancel",
    doc: "Cancels the tweens of an Entity that was despawned before the Tick.",
    systems: {
      cancel: defineSystem({
        run(world) {
          if (target.dead === undefined) return;
          cancelTweens(world, target.dead);
          cancelled++;
        },
      }),
    },
  }));
  const toy = spawnToy(sim);
  sim.world.despawn(toy);
  target.dead = toy;
  sim.step(1);
  assertEquals(cancelled, 1);
  assertEquals(sim.world.isAlive(toy), false);
  sim.dispose();
});

Deno.test("tweenSequence chains steps with computed delays; each step continues from the last", () => {
  const sim = simulation();
  const toy = spawnToy(sim);
  const finished = sim.world.events.reader("tweenFinished");
  const ids = tweenSequence(sim.world, toy, [
    { path: "transform.position.x", to: 10, duration: 0.5, ease: "linear" },
    { path: "transform.position.x", by: -4, duration: 0.25, ease: "linear", yoyo: true, repeat: 1 },
    { path: "transform.position.x", to: 0, duration: 0.5, delay: 0.25, ease: "linear" },
  ]);
  assertEquals(ids, [1, 2, 3]);
  assertEquals(sim.world.get(toy.id)!.tweens!.list.map((t) => t.delay), [0, 0.5, 1.25]);

  const values = sample(sim, toy, 105);
  assertAlmostEquals(values[29], 10, 1e-9, "step 1 done (step 2 starts in the same Tick)");
  assertAlmostEquals(values[44], 6, 1e-9, "step 2 at its turning point");
  assertAlmostEquals(values[59], 10, 1e-9, "step 2 back");
  assertAlmostEquals(values[74], 10, 1e-9, "step 3 still in its own delay");
  assertAlmostEquals(values[89], 5, 1e-9, "step 3 halfway");
  assertEquals(values[104], 0);
  assertEquals(finished.read().map((e) => e.id), [1, 2, 3]);
  sim.dispose();
});

Deno.test("tweenSequence: only the last step may repeat forever; a bad step appends nothing", () => {
  const sim = simulation();
  const toy = spawnToy(sim);
  assertCode(
    () =>
      tweenSequence(sim.world, toy, [
        { path: "transform.position.x", to: 1, duration: 1, repeat: -1 },
        { path: "transform.position.x", to: 0, duration: 1 },
      ]),
    "TAE5003",
  );
  assertCode(
    () =>
      tweenSequence(sim.world, toy, [
        { path: "transform.position.x", to: 1, duration: 1 },
        { path: "transform.rotation.x" as "transform.position.x", to: 0, duration: 1 },
      ]),
    "TAE5001",
  );
  assertEquals(sim.world.has(toy, "tweens"), false);
  assertEquals(tweenSequence(sim.world, toy, []), []);
  const ids = tweenSequence(sim.world, toy, [
    { path: "transform.position.x", to: 1, duration: 1 },
    { path: "transform.position.y", to: 1, duration: 1, repeat: -1 },
  ]);
  assertEquals(ids, [1, 2]);
  sim.dispose();
});

Deno.test("two tweens on one path: the one added later wins each Tick", () => {
  const sim = simulation();
  const toy = spawnToy(sim);
  tween(sim.world, toy, "transform.position.x", { to: 100, duration: 1, ease: "linear" });
  // Without `from`, the second tween would start from the value the first one wrote this Tick.
  tween(sim.world, toy, "transform.position.x", { from: 0, to: -1, duration: 0.5, ease: "linear" });
  sim.step(15);
  assertAlmostEquals(toy.transform.position.x, -0.5, 1e-9);
  sim.step(15);
  assertEquals(toy.transform.position.x, -1);
  sim.step(1); // only the first tween is left
  assertAlmostEquals(toy.transform.position.x, 31 * 100 / 60, 1e-9);
  sim.dispose();
});

Deno.test("tweens follow Ticks: paused Frames do not advance them, step() does", () => {
  const sim = simulation();
  const toy = spawnToy(sim);
  tween(sim.world, toy, "transform.position.x", { to: 60, duration: 1, ease: "linear" });
  sim.time.pause();
  sim.advance(0.5);
  assertEquals(toy.transform.position.x, 0);
  sim.step(6);
  assertAlmostEquals(toy.transform.position.x, 6, 1e-9);
  sim.time.resume();
  const report = sim.advance(0.1);
  assertAlmostEquals(toy.transform.position.x, 6 + report.ticksRun, 1e-9);
  assert(report.ticksRun > 0);
  sim.dispose();
});

Deno.test("animation.tweens runs in postTick after physicsWriteback and before core.hierarchy", () => {
  const sim = simulation();
  const systems = sim.registry.systems();
  const tweens = systems.find((s) => s.name === "animation.tweens")!;
  assertEquals(tweens.phase, "postTick");
  assertEquals(tweens.labels, ["animation"]);
  assertEquals(tweens.plugin, "animation");
  const order = systems.map((s) => s.name);
  assert(order.indexOf("animation.tweens") < order.indexOf("core.hierarchy"), order.join(", "));
  assert(
    sim.describeSchedule().includes("after physicsWriteback, before core.hierarchy"),
    sim.describeSchedule(),
  );

  // A tweened parent moves its child in the same Tick.
  const parent = spawnToy(sim);
  const child = sim.world.spawn({
    transform: {},
    parent: { entity: parent.id, position: { x: 1, y: 0, z: 0 } },
  });
  tween(sim.world, parent, "transform.position.x", { to: 60, duration: 1, ease: "linear" });
  sim.step(1);
  assertAlmostEquals(parent.transform.position.x, 1, 1e-9);
  assertAlmostEquals(child.transform.position.x, 2, 1e-9);
  sim.dispose();
});

Deno.test("tweens are plain data: JSON round-trip and structuredClone keep them intact", () => {
  const sim = simulation();
  const toy = spawnToy(sim);
  tween(sim.world, toy, "transform.position.x", { by: 2, duration: 1, repeat: -1, yoyo: true });
  sim.step(10);
  const data = sim.world.get(toy.id)!.tweens!;
  assertEquals(JSON.parse(JSON.stringify(data)), data);
  assertEquals(structuredClone(data), data);
  sim.dispose();
});

Deno.test("same Seed and same tweens give bit-identical values (determinism)", () => {
  const run = () => {
    const sim = simulation();
    const toy = spawnToy(sim, 0.3);
    tween(sim.world, toy, "transform.position.x", { by: 1.7, duration: 0.37, ease: "springy" });
    tween(sim.world, toy, "transform.position.y", {
      to: 2,
      duration: 0.9,
      repeat: -1,
      yoyo: true,
      ease: "easeInOutElastic",
    });
    sim.step(500);
    const result = { ...toy.transform.position };
    sim.dispose();
    return result;
  };
  assertEquals(run(), run());
});
