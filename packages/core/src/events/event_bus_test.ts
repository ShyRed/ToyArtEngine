import { assert, assertEquals, assertStrictEquals, assertThrows } from "@std/assert";
import { field } from "../ecs/schema.ts";
import { isToyArtError, ToyArtError } from "../errors/toyart_error.ts";
import { captureLogs } from "../log/logger.ts";
import { didYouMean } from "../errors/did_you_mean.ts";
import { createSimulation } from "../loop/simulation.ts";
import { definePlugin } from "../schedule/plugin.ts";
import { defineSystem } from "../schedule/system.ts";
import { defineEvent } from "./event.ts";
import { createEventBus, type EventBusOptions } from "./event_bus.ts";

declare module "../../mod.ts" {
  interface EventTypes {
    busPing: { n: number };
    busPong: { n: number };
  }
}

const EVENTS = [
  { name: "busPing", fields: { n: field.number() } },
  { name: "busPong", fields: { n: field.number() } },
];

function bus(options: Partial<EventBusOptions> = {}) {
  return createEventBus({
    events: EVENTS,
    validate: false,
    maxEventBacklog: 1024,
    similarNames: (name) => didYouMean(name, EVENTS.map((event) => event.name)),
    ...options,
  });
}

/** Payload numbers of a read. */
const ns = (events: readonly { n: number }[]) => events.map((event) => event.n);

Deno.test("each reader sees each event exactly once, oldest first", () => {
  const events = bus();
  const a = events.reader("busPing");
  const b = events.reader("busPing");
  events.emit("busPing", { n: 1 });
  events.emit("busPing", { n: 2 });
  assertEquals(ns(a.read()), [1, 2]);
  assertEquals(ns(a.read()), []);
  events.emit("busPing", { n: 3 });
  assertEquals(ns(a.read()), [3]);
  assertEquals(ns(b.read()), [1, 2, 3]);
});

Deno.test("emit stores the caller's payload object", () => {
  const events = bus();
  const reader = events.reader("busPing");
  const payload = { n: 7 };
  events.emit("busPing", payload);
  assertStrictEquals(reader.read()[0], payload);
});

Deno.test("an external reader starts after the newest event", () => {
  const events = bus();
  const early = events.reader("busPing");
  events.emit("busPing", { n: 1 });
  const late = events.reader("busPing");
  events.emit("busPing", { n: 2 });
  assertEquals(ns(late.read()), [2]);
  assertEquals(ns(early.read()), [1, 2]);
});

Deno.test("the result array is reused by the next read of the same reader", () => {
  const events = bus();
  const reader = events.reader("busPing");
  events.emit("busPing", { n: 1 });
  const first = reader.read();
  events.emit("busPing", { n: 2 });
  const second = reader.read();
  assertStrictEquals(first, second);
  assertEquals(ns(second), [2]);
});

Deno.test("event types are independent channels", () => {
  const events = bus();
  const pings = events.reader("busPing");
  const pongs = events.reader("busPong");
  events.emit("busPong", { n: 9 });
  assertEquals(ns(pings.read()), []);
  assertEquals(ns(pongs.read()), [9]);
});

Deno.test("events of a type with no reader are dropped at emit and logged at debug", () => {
  const events = bus();
  const logs = captureLogs();
  try {
    events.emit("busPing", { n: 1 });
    const reader = events.reader("busPing");
    assertEquals(ns(reader.read()), []);
    assertEquals(events.typesEmittedWithoutReader(), ["busPing"]);
  } finally {
    logs.dispose();
  }
});

Deno.test("a disposed reader reads nothing and no longer holds events back", () => {
  const events = bus({ maxEventBacklog: 2 });
  const kept = events.reader("busPing");
  const dropped = events.reader("busPing");
  dropped.dispose();
  dropped.dispose(); // twice is fine
  events.emit("busPing", { n: 1 });
  assertEquals(ns(dropped.read()), []);
  assertEquals(ns(kept.read()), [1]);
});

Deno.test("the backlog cap drops the oldest events and warns TAE1109 once per type", () => {
  const logs = captureLogs();
  try {
    const events = bus({ maxEventBacklog: 3 });
    const lagging = events.reader("busPing");
    const fast = events.reader("busPing");
    for (let n = 1; n <= 5; n++) {
      events.emit("busPing", { n });
      assertEquals(ns(fast.read()), [n]);
    }
    assertEquals(ns(lagging.read()), [3, 4, 5]);
    for (let n = 6; n <= 10; n++) events.emit("busPing", { n });
    assertEquals(ns(lagging.read()), [8, 9, 10]);
    const warnings = logs.records.filter((record) => record.code === "TAE1109");
    assertEquals(warnings.length, 1);
    assertEquals(warnings[0].level, "warn");
    assertEquals(warnings[0].category, "events");
  } finally {
    logs.dispose();
  }
});

Deno.test("System events read only declared types (TAE1108) and may emit any type", () => {
  const events = bus();
  const ctxEvents = events.createSystemEvents("hello.squash", ["busPing"]);
  const pongs = events.reader("busPong");
  events.emit("busPing", { n: 1 });
  assertEquals(ns(ctxEvents.read("busPing")), [1]);
  assertEquals(ns(ctxEvents.read("busPing")), []); // second read in one run: empty
  ctxEvents.emit("busPong", { n: 2 });
  assertEquals(ns(pongs.read()), [2]);
  const error = assertThrows(
    () => ctxEvents.read("busPong" as "busPing"),
    ToyArtError,
  );
  assert(isToyArtError(error, "TAE1108"));
  assertEquals(error.details, { system: "hello.squash", event: "busPong" });
  assert(error.fix.includes("reads"), error.fix);
});

Deno.test("a System cursor exists from creation, before any emit", () => {
  const events = bus();
  const ctxEvents = events.createSystemEvents("hello.squash", ["busPing"]);
  events.emit("busPing", { n: 1 }); // kept: there is a declared reader
  assertEquals(ns(ctxEvents.read("busPing")), [1]);
});

Deno.test("unknown event names throw TAE1204 with did-you-mean", () => {
  const events = bus();
  for (
    const call of [
      () => events.emit("busPng" as "busPing", { n: 1 }),
      () => events.reader("busPng" as "busPing"),
      () => events.createSystemEvents("hello.squash", ["busPng"]),
    ]
  ) {
    const error = assertThrows(call, ToyArtError);
    assert(isToyArtError(error, "TAE1204"));
    assert(error.why.includes('"busPing"'), error.why);
  }
});

Deno.test("with validation on, an invalid payload throws TAE1003 listing every problem", () => {
  const events = bus({ validate: true });
  const reader = events.reader("busPing");
  const error = assertThrows(
    () => events.emit("busPing", { n: "fast" } as unknown as { n: number }),
    ToyArtError,
  );
  assert(isToyArtError(error, "TAE1003"));
  assert(error.problems.length >= 1);
  assert(error.problems[0].path.startsWith("busPing"), error.problems[0].path);
  assertEquals(ns(reader.read()), []);
  events.emit("busPing", { n: 1 });
  assertEquals(ns(reader.read()), [1]);
});

// --- Delivery through the Simulation ------------------------------------------------------------

const Ping = defineEvent("busPing", { doc: "Test ping.", fields: { n: field.number() } });
const Pong = defineEvent("busPong", { doc: "Test pong.", fields: { n: field.number() } });

/** Records what each reading System saw per run, as "<label>:<n,n,...>". */
function deliveryGame(options: { maxEventBacklog?: number } = {}) {
  const seen: string[] = [];
  let next = 0;
  const note = (label: string, events: readonly { n: number }[]) => {
    if (events.length > 0) seen.push(`${label}:${ns(events).join(",")}`);
  };
  const plugin = definePlugin({
    name: "delivery",
    events: [Ping, Pong],
    systems: {
      emitEachTick: defineSystem({
        run: (_world, { events }) => events.emit("busPing", { n: ++next }),
      }),
      readInPostTick: defineSystem({
        phase: "postTick",
        reads: ["busPing"],
        run: (_world, { events }) => note("postTick", events.read("busPing")),
      }),
      readInPreRender: defineSystem({
        phase: "preRender",
        reads: ["busPing"],
        run: (_world, { events }) => note("preRender", events.read("busPing")),
      }),
    },
  });
  const simulation = createSimulation({ plugins: [plugin], ...options });
  return { simulation, seen };
}

Deno.test("a Tick emit is read in postTick of the same Tick, however many Ticks a Frame runs", () => {
  const logs = captureLogs();
  try {
    const { simulation, seen } = deliveryGame();
    simulation.advance(5 / 60); // a 5-Tick Frame
    assertEquals(seen, [
      "postTick:1",
      "postTick:2",
      "postTick:3",
      "postTick:4",
      "postTick:5",
      "preRender:1,2,3,4,5",
    ]);
  } finally {
    logs.dispose();
  }
});

Deno.test("0-Tick and paused Frames deliver nothing new and lose nothing", () => {
  const { simulation, seen } = deliveryGame();
  simulation.advance(1 / 240); // 0 Ticks
  assertEquals(seen, []);
  simulation.step(2);
  simulation.time.pause();
  simulation.advance(1);
  simulation.advance(1);
  assertEquals(seen, ["postTick:1", "postTick:2", "preRender:1,2"]);
  simulation.time.resume();
  simulation.advance(1 / 60);
  assertEquals(seen.slice(3), ["postTick:3", "preRender:3"]);
});

Deno.test("same-phase emits: earlier Systems' events are read now, later Systems' events next run", () => {
  const seen: string[] = [];
  const plugin = definePlugin({
    name: "samePhase",
    events: [Ping, Pong],
    systems: {
      early: defineSystem({ run: (_world, { events }) => events.emit("busPing", { n: 1 }) }),
      reader: defineSystem({
        reads: ["busPing", "busPong"],
        run: (_world, { events, time }) => {
          seen.push(
            `tick ${time.tick} ping:${ns(events.read("busPing"))} pong:${
              ns(events.read("busPong"))
            }`,
          );
          // Emitted after reading: returned by the next run, not this one.
          events.emit("busPong", { n: 10 + time.tick });
          seen.push(`again:${ns(events.read("busPing")).length}`);
        },
      }),
      late: defineSystem({ run: (_world, { events }) => events.emit("busPing", { n: 2 }) }),
    },
  });
  const simulation = createSimulation({ plugins: [plugin] });
  simulation.step(2);
  assertEquals(seen, [
    "tick 0 ping:1 pong:",
    "again:0",
    "tick 1 ping:2,1 pong:10",
    "again:0",
  ]);
});

Deno.test("events emitted during Plugin setup reach every declared reader", () => {
  const seen: number[][] = [];
  const plugin = definePlugin({
    name: "setupEmit",
    events: [Ping],
    systems: {
      reader: defineSystem({
        reads: ["busPing"],
        run: (_world, { events }) => void seen.push(ns(events.read("busPing"))),
      }),
    },
    setup: (world) => world.events.emit("busPing", { n: 42 }),
  });
  createSimulation({ plugins: [plugin] }).step(2);
  assertEquals(seen, [[42], []]);
});

Deno.test("a reader that does not run lets the backlog overflow: TAE1109 once per type", () => {
  const logs = captureLogs();
  try {
    const { simulation, seen } = deliveryGame({ maxEventBacklog: 4 });
    simulation.setSystemEnabled("delivery.readInPostTick", false);
    simulation.step(10);
    assertEquals(seen, ["preRender:7,8,9,10"]);
    simulation.step(10);
    assertEquals(logs.records.filter((record) => record.code === "TAE1109").length, 1);
    simulation.setSystemEnabled("delivery.readInPostTick", true);
    simulation.step(1);
    assertEquals(seen.slice(-2), ["postTick:18,19,20,21", "preRender:21"]);
  } finally {
    logs.dispose();
  }
});

Deno.test("reading an undeclared event inside a System fails with TAE1108", () => {
  const plugin = definePlugin({
    name: "sneaky",
    events: [Ping],
    systems: {
      peek: defineSystem({
        run: (_world, { events }) => void (events.read as (name: string) => unknown)("busPing"),
      }),
    },
  });
  const error = assertThrows(() => createSimulation({ plugins: [plugin] }).step(1), ToyArtError);
  assert(isToyArtError(error, "TAE1107"));
  assert(isToyArtError(error.cause, "TAE1108"), String(error.cause));
});

Deno.test("reads of an unregistered event fail at createSimulation with TAE1204", () => {
  const plugin = definePlugin({
    name: "typo",
    events: [Ping],
    systems: { reader: defineSystem({ reads: ["busPnig" as "busPing"], run: () => {} }) },
  });
  const error = assertThrows(() => createSimulation({ plugins: [plugin] }), ToyArtError);
  assert(isToyArtError(error, "TAE1204"));
  assert(error.why.includes('"busPing"'), error.why);
});

Deno.test("describeSchedule names event types emitted with no reader", () => {
  const plugin = definePlugin({ name: "lonely", events: [Ping, Pong] });
  const simulation = createSimulation({ plugins: [plugin] });
  const logs = captureLogs();
  try {
    simulation.world.events.emit("busPong", { n: 1 });
  } finally {
    logs.dispose();
  }
  assert(
    simulation.describeSchedule().endsWith("\nevents emitted with no reader: busPong\n"),
    simulation.describeSchedule(),
  );
});
