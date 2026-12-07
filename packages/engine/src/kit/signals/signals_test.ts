/**
 * Signals (M16 contract §7): switches (toggle, momentary, the ownership request online), pressure
 * plates by layer and count, timers (delay, pulse, repeat), gates in one pass, movers, the Level
 * clear, TAE9033 and TAE9038.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { captureLogs, isToyArtError } from "@toyart/core";
import { defineLevel } from "../../../mod.ts";
import { kitPlugins } from "../kit_plugin.ts";
import {
  capture,
  enterTrigger,
  exitTrigger,
  goOnline,
  kitGame,
  settle,
} from "../combat/kit_test_support.ts";

function signalsGame() {
  return kitGame([kitPlugins.interaction(), kitPlugins.signals()]);
}

Deno.test("a toggle switch flips on interacted; a momentary one turns off after momentaryS", () => {
  const game = signalsGame();
  try {
    const world = game.world;
    const lever = world.spawn({
      transform: {},
      interactable: {},
      signalSwitch: { signal: "door" },
    });
    const button = world.spawn({
      transform: {},
      interactable: {},
      signalSwitch: { signal: "bell", mode: "momentary", momentaryS: 0.1 },
    });
    const changes = capture(game, "signalChanged");
    game.step(1);
    assertEquals(world.resource("signals").get("door"), false);
    game.events.emit("interacted", { entity: lever.id, actor: null, slot: 0 });
    game.events.emit("interacted", { entity: button.id, actor: null, slot: 0 });
    game.step(1);
    assertEquals(lever.signalSwitch.on, true);
    assertEquals(world.resource("signals").get("door"), true);
    assertEquals(world.resource("signals").get("bell"), true);
    game.step(6);
    assertEquals(world.resource("signals").get("bell"), false, "momentary ended");
    game.events.emit("interacted", { entity: lever.id, actor: null, slot: 0 });
    game.step(1);
    assertEquals(world.resource("signals").get("door"), false);
    assertEquals(changes.poll().map((change) => `${change.name}:${change.on}`), [
      "door:true",
      "bell:true",
      "bell:false",
      "door:false",
    ]);
  } finally {
    game.stop();
  }
});

Deno.test("a pressure plate counts overlapping Entities on its layers", () => {
  const game = signalsGame();
  try {
    const world = game.world;
    const plate = world.spawn({ transform: {}, pressurePlate: { signal: "gate", minCount: 2 } });
    const a = world.spawn({ transform: {}, collider: { layer: "player" } });
    const b = world.spawn({ transform: {}, characterController: { layer: "npc" } });
    const wall = world.spawn({ transform: {}, collider: { layer: "world" } });
    const signals = world.resource("signals");
    enterTrigger(game, plate.id, a.id);
    enterTrigger(game, plate.id, wall.id);
    game.step(1);
    assertEquals(signals.get("gate"), false, "one counted Entity of 2");
    enterTrigger(game, plate.id, b.id);
    game.step(1);
    assertEquals(signals.get("gate"), true);
    exitTrigger(game, plate.id, wall.id);
    game.step(1);
    assertEquals(signals.get("gate"), true, "the uncounted wall leaving changes nothing");
    exitTrigger(game, plate.id, a.id);
    game.step(1);
    assertEquals(signals.get("gate"), false);
  } finally {
    game.stop();
  }
});

Deno.test("timers delay, pulse and repeat their input", () => {
  const game = signalsGame();
  try {
    const world = game.world;
    const lever = world.spawn({ transform: {}, signalSwitch: { signal: "start" } });
    world.spawn({
      transform: {},
      signalTimer: { input: "start", output: "late", delayS: 0.05, mode: "delay" },
    });
    world.spawn({
      transform: {},
      signalTimer: { input: "start", output: "blip", delayS: 0, periodS: 0.05, mode: "pulse" },
    });
    world.spawn({
      transform: {},
      signalTimer: { input: "start", output: "blink", delayS: 0, periodS: 1 / 30, mode: "repeat" },
    });
    const signals = world.resource("signals");
    const trace: string[] = [];
    lever.signalSwitch.on = true;
    for (let tick = 0; tick < 8; tick++) {
      game.step(1);
      trace.push(
        [signals.get("late"), signals.get("blip"), signals.get("blink")].map(Number).join(""),
      );
    }
    // The switch drives "start" in the same evaluation, before the timers.
    // late: delay 3 Ticks; blip: pulse of 3 Ticks; blink: 2 Ticks on, 2 off.
    assertEquals(trace, ["011", "011", "010", "100", "101", "101", "100", "100"]);
    lever.signalSwitch.on = false;
    game.step(1);
    assertEquals([signals.get("late"), signals.get("blip"), signals.get("blink")], [
      false,
      false,
      false,
    ]);
  } finally {
    game.stop();
  }
});

Deno.test("gates combine Signals in one pass in Entity order", () => {
  const game = signalsGame();
  try {
    const world = game.world;
    const a = world.spawn({ transform: {}, signalSwitch: { signal: "a" } });
    world.spawn({ transform: {}, signalSwitch: { signal: "b" } });
    // Reads "both", which a later gate writes: last Tick's value.
    world.spawn({ transform: {}, signalGate: { inputs: ["both"], op: "not", output: "neither" } });
    world.spawn({ transform: {}, signalGate: { inputs: ["a", "b"], op: "and", output: "both" } });
    world.spawn({ transform: {}, signalGate: { inputs: ["a", "b"], op: "or", output: "any" } });
    world.spawn({ transform: {}, signalGate: { inputs: ["a", "b"], op: "xor", output: "one" } });
    const signals = world.resource("signals");
    game.step(1);
    assertEquals([signals.get("both"), signals.get("any"), signals.get("one")], [
      false,
      false,
      false,
    ]);
    assertEquals(signals.get("neither"), true);
    a.signalSwitch.on = true;
    game.step(1);
    assertEquals([signals.get("both"), signals.get("any"), signals.get("one")], [
      false,
      true,
      true,
    ]);
    world.query({ with: ["signalSwitch"] }).entities[1].signalSwitch.on = true;
    game.step(1);
    assertEquals(signals.get("both"), true);
    assertEquals(signals.get("neither"), true, "the earlier gate still sees last Tick's both");
    game.step(1);
    assertEquals(signals.get("neither"), false);
  } finally {
    game.stop();
  }
});

Deno.test("a mover slides to closed + offset while its Signal is on, and back", () => {
  const game = signalsGame();
  try {
    const world = game.world;
    const lever = world.spawn({ transform: {}, signalSwitch: { signal: "lift" } });
    const lift = world.spawn({
      transform: { position: { x: 1, y: 0, z: 0 } },
      signalMover: { signal: "lift", offset: { x: 0, y: 2, z: 0 }, speedMps: 6 },
    });
    const door = world.spawn({
      transform: {},
      signalMover: { signal: "lift", offset: { x: 1, y: 0, z: 0 }, invert: true },
    });
    game.step(2);
    assertEquals(lift.transform.position.y, 0);
    assert(door.transform.position.x > 0, "inverted: open while the Signal is off");
    lever.signalSwitch.on = true;
    game.step(10); // 6 m/s × 1/60 s = 0.1 m per Tick
    assert(Math.abs(lift.transform.position.y - 0.9) < 0.11, String(lift.transform.position.y));
    game.step(30);
    assertEquals(lift.transform.position, { x: 1, y: 2, z: 0 });
    lever.signalSwitch.on = false;
    game.step(40);
    assertEquals(lift.transform.position, { x: 1, y: 0, z: 0 });
  } finally {
    game.stop();
  }
});

Deno.test("a mover whose Signal nothing drives warns once (TAE9033); bad names fail (TAE9038)", () => {
  const game = signalsGame();
  const logs = captureLogs();
  try {
    game.world.spawn({ transform: {}, signalMover: { signal: "ghost" } });
    game.world.spawn({ transform: {}, signalMover: { signal: "ghost" } });
    game.step(5);
    assertEquals(logs.records.filter((r) => r.message.includes("TAE9033")).length, 1);
    const error = assertThrows(() => game.world.resource("signals").set("Bad Name", true));
    assert(isToyArtError(error, "TAE9038"));
  } finally {
    logs.dispose();
    game.stop();
  }
});

Deno.test("online, using a switch another client owns requests ownership, then flips", async () => {
  const game = signalsGame();
  try {
    const room = goOnline(game);
    const lever = game.world.spawn({
      transform: {},
      signalSwitch: { signal: "door" },
      networked: {},
      netEntity: { netId: 9, owner: 2 },
      netRemote: {},
    });
    game.step(1);
    game.events.emit("interacted", { entity: lever.id, actor: null, slot: 1 });
    game.step(1);
    assertEquals(lever.signalSwitch.on, false, "not ours yet");
    assertEquals(room.ownershipRequests.map((request) => request.entity), [lever.id]);
    game.world.remove(lever, "netRemote"); // the grant makes it ours
    lever.netEntity.owner = 1;
    room.ownershipRequests[0].resolve(true);
    await settle();
    game.step(1);
    assertEquals(lever.signalSwitch.on, true);
    assertEquals(game.world.resource("signals").get("door"), true);
  } finally {
    game.stop();
  }
});

Deno.test("loading a Level clears the Signals", async () => {
  const game = kitGame([kitPlugins.signals()], { level: defineLevel({ name: "one" }) });
  await game.start();
  try {
    const signals = game.world.resource("signals");
    game.step(1);
    signals.set("bridge", true);
    assertEquals(signals.get("bridge"), true);
    await game.loadLevel(defineLevel({ name: "two" }));
    game.step(1);
    assertEquals(signals.get("bridge"), false);
  } finally {
    game.stop();
  }
});

Deno.test("reloading the same Level clears the Signals too", async () => {
  const one = defineLevel({ name: "one" });
  const game = kitGame([kitPlugins.signals()], { level: one });
  await game.start();
  try {
    const signals = game.world.resource("signals");
    game.step(1);
    signals.set("bridge", true);
    await game.loadLevel(one);
    game.step(1);
    assertEquals(signals.get("bridge"), false);
  } finally {
    game.stop();
  }
});

Deno.test("an inverted mover keeps its authored closed position across a Level load", async () => {
  const one = defineLevel({
    name: "one",
    entities: [{
      transform: {},
      signalMover: { signal: "open", invert: true, offset: { x: 0, y: 3, z: 0 }, speedMps: 2 },
    }],
  });
  const logs = captureLogs(); // TAE9033: nothing drives "open" in this test
  const game = kitGame([kitPlugins.signals()], { level: one });
  await game.start();
  try {
    const door = () => game.world.query({ with: ["signalMover", "transform"] }).entities[0];
    game.step(300);
    assertEquals(door().transform.position.y, 3, "open while the Signal is off (inverted)");
    game.world.resource("signals").set("open", true);
    game.step(300);
    assertEquals(door().transform.position.y, 0, "closed exactly where it was authored");
  } finally {
    game.stop();
    logs.dispose();
  }
});
