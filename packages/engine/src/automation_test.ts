/**
 * The automation API headless (DEV-17, §8.5 of the M01 contract, §10.6 of the M02 contract): every
 * method, its JSON copies and its errors, including stateHash, raycast, physicsDebug, input
 * recording and replay, and haptics.lastPlay.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertRejects, assertThrows } from "@std/assert";
import {
  captureLogs,
  createGame,
  defineLevel,
  getLogger,
  type HeadlessGame,
  isToyArtError,
  setLogLevel,
  ToyArtError,
} from "../mod.ts";
import { pixelStats } from "./automation.ts";
import { coreErrors } from "@toyart/core";
import { engineTestPlugin } from "./testing/engine_test_plugin.ts";

const level = defineLevel({
  name: "automationTest",
  entities: [
    { name: { value: "walker" }, transform: {}, engineTestMover: { speed: 3, label: "w" } },
    { name: { value: "rock" }, transform: { position: { x: 4 } } },
    { name: { value: "hidden rock" }, transform: {}, hidden: {} },
  ],
});

/** A static 10 × 1 × 10 m slab with its top at y = 0 (raycast target). */
const slab = {
  name: { value: "slab" },
  transform: { position: { x: 0, y: -0.5, z: 0 } },
  collider: { shape: { kind: "box" as const, size: { x: 10, y: 1, z: 10 } } },
};

/** A started headless Game with the test Plugin and Level; restores the log level afterwards. */
async function withGame(fn: (game: HeadlessGame) => void | Promise<void>): Promise<void> {
  const game = createGame({ headless: true, plugins: [engineTestPlugin], level });
  try {
    await game.start();
    await game.loadAutomation();
    await fn(game);
  } finally {
    if (game.state !== "stopped") game.stop();
    setLogLevel("*", "info");
  }
}

Deno.test("state, pause, resume, setTimeScale and step", async () => {
  await withGame(async (game) => {
    const t = await game.loadAutomation();
    assertEquals(t.version, 1);
    assertEquals(t.state(), {
      ready: true,
      state: "running",
      paused: false,
      tick: 0,
      frame: 0,
      timeScale: 1,
      backend: "none",
      entityCount: 3,
      fps: 0,
      editor: { available: false, mode: "play", loaded: false },
      room: {
        status: "offline",
        encoding: "msgpack",
        roomId: null,
        joinCode: null,
        playerId: null,
        players: 0,
        rttMs: 0,
        snapshots: 0,
      },
      firstPlayableMs: null,
    });
    t.pause();
    assertEquals(t.state().paused, true);
    assertEquals(t.step(5).tick, 5);
    assertEquals(t.step().tick, 6);
    t.resume();
    t.setTimeScale(2);
    assertEquals(t.state().timeScale, 2);
    assert(isToyArtError(assertThrows(() => t.setTimeScale(5)), "TAE1106"));
    assert(isToyArtError(assertThrows(() => t.step(-1)), "TAE1104"));
    assertEquals(
      t.errors().map((e) => e.code),
      ["TAE1106", "TAE1104"],
      "errors thrown by automation methods are recorded",
    );
  });
});

Deno.test("find filters by with, without and name, in ascending id order", async () => {
  await withGame(async (game) => {
    const t = await game.loadAutomation();
    const all = t.find();
    assertEquals(all, [...all].sort((a, b) => a - b));
    assertEquals(all.length, 3);
    assertEquals(t.find({ with: ["engineTestMover"] }).length, 1);
    assertEquals(t.find({ with: ["transform"], without: ["hidden"] }).length, 2);
    assertEquals(t.find({ name: "rock" }).length, 1);
    assertEquals(t.find({ name: "nothing" }), []);
    const error = assertThrows(() => t.find({ with: ["transfrom"] }), ToyArtError);
    assert(isToyArtError(error, "TAE1001"));
    assert(error.why.includes('"transform"'));
  });
});

Deno.test("get and entity return JSON copies; dead ids throw TAE9005 or give null", async () => {
  await withGame(async (game) => {
    const t = await game.loadAutomation();
    const [walker] = t.find({ name: "walker" });
    const mover = t.get(walker, "engineTestMover") as { speed: number; label: string };
    assertEquals(mover, { speed: 3, label: "w" });
    mover.speed = 99;
    assertEquals((t.get(walker, "engineTestMover") as { speed: number }).speed, 3);
    assertEquals(t.get(walker, "hidden"), null);
    assert(isToyArtError(assertThrows(() => t.get(walker, "nope")), "TAE1001"));

    const entity = t.entity(walker);
    assert(entity !== null);
    assertEquals(entity.id, walker);
    assertEquals(Object.keys(entity).sort(), ["engineTestMover", "id", "name", "transform"]);
    assertEquals(JSON.parse(JSON.stringify(entity)), entity);

    game.world.despawn(game.world.get(walker as never)!);
    assertEquals(t.entity(walker), null);
    const dead = assertThrows(() => t.get(walker, "transform"), ToyArtError);
    assert(isToyArtError(dead, "TAE9005"));
    assertEquals(dead.details.entity, walker);
  });
});

Deno.test("set deep-merges into live data, adds missing Components and validates", async () => {
  await withGame(async (game) => {
    const t = await game.loadAutomation();
    const [walker] = t.find({ name: "walker" });
    const live = game.world.get(walker as never)!;
    const transform = (live as unknown as { transform: { position: { x: number; y: number } } })
      .transform;

    t.set(walker, "transform", { position: { y: 2 } });
    assertEquals(transform.position.y, 2, "merged into the same object");
    assertEquals(transform.position.x, 0);

    const [rock] = t.find({ name: "rock" });
    t.set(rock, "engineTestMover", { speed: 1 });
    assertEquals(t.get(rock, "engineTestMover"), { speed: 1, label: "" });
    assertEquals(t.find({ with: ["engineTestMover"] }).length, 2, "added at once (outside phases)");

    const invalid = assertThrows(
      () => t.set(walker, "engineTestMover", { speed: -5 }),
      ToyArtError,
    );
    assert(isToyArtError(invalid, "TAE1003"));
    assertEquals(invalid.problems[0].path, "engineTestMover.speed");
    assertEquals((t.get(walker, "engineTestMover") as { speed: number }).speed, 3, "unchanged");
    assert(isToyArtError(assertThrows(() => t.set(12345, "transform", {})), "TAE9005"));
  });
});

Deno.test("input injection drives Systems; unknown names throw TAE3001", async () => {
  await withGame(async (game) => {
    const t = await game.loadAutomation();
    t.input.setAxis("move", { x: 1, y: 0 }, { ticks: 2 });
    t.input.press("jump", { ticks: 1 });
    t.step(1);
    assertEquals(game.input.axis("move").x, 1);
    assertEquals(game.input.pressed("jump"), true);
    t.input.release("jump");
    t.input.clear();
    t.step(1);
    assertEquals(game.input.axis("move").x, 0);
    assert(isToyArtError(assertThrows(() => t.input.press("dance" as never)), "TAE3001"));

    // The test System moved the walker 3 m/s for 2 Ticks.
    const [walker] = t.find({ name: "walker" });
    const x = (t.get(walker, "transform") as { position: { x: number } }).position.x;
    assertAlmostEquals(x, 0.1, 1e-12);
  });
});

Deno.test("capture rejects with TAE2002 in headless Games", async () => {
  await withGame(async (game) => {
    const error = await assertRejects(() => game.automation!.capture(), ToyArtError);
    assert(isToyArtError(error, "TAE2002"));
    assertEquals(error.details.reason, "headless");
  });
});

Deno.test("systems, registry, logs, errors and setLogLevel", async () => {
  await withGame(async (game) => {
    const t = await game.loadAutomation();
    assertEquals(t.systems(), game.printSystems());

    const registry = t.registry() as {
      plugins: { name: string }[];
      components: { name: string; fields: unknown }[];
      systems: { name: string }[];
      resources: { name: string }[];
    };
    assertEquals(JSON.parse(JSON.stringify(registry)), registry);
    assert(registry.components.some((c) => c.name === "engineTestMover"));
    assert(registry.systems.some((s) => s.name === "engineTest.move"));
    assert(registry.resources.some((r) => r.name === "engineTestCounter"));

    const quiet = captureLogs(); // keeps the expected warnings off the console
    const log = getLogger("engineTestAutomation");
    t.setLogLevel("engineTestAutomation", "debug");
    log.debug("a debug line", { n: 1 });
    log.warn(coreErrors.catchUpLimitReached({ dropped: 2, maxCatchUpTicks: 5 }));
    log.warn("an uncoded warning");
    quiet.dispose();

    const mine = t.logs({ category: "engineTestAutomation" });
    assertEquals(mine.map((r) => r.level), ["debug", "warn", "warn"]);
    assertEquals(t.logs({ category: "engineTestAutomation", level: "warn" }).length, 2);
    assertEquals(t.logs({ code: "TAE1105" }).length, 1);

    const coded = t.errors().filter((e) => e.code === "TAE1105");
    assertEquals(coded.length, 1);
    assertEquals(coded[0].level, "warn");
    assertEquals(coded[0].details.dropped, 2);
    setLogLevel("engineTestAutomation", "info");
  });
});

Deno.test("stateHash matches game.stateHash; components restricts it; unknown names throw TAE1001", async () => {
  await withGame(async (game) => {
    const t = await game.loadAutomation();
    assertEquals(t.stateHash(), game.stateHash());
    assertEquals(t.stateHash(["transform"]), game.stateHash({ components: ["transform"] }));
    const before = t.stateHash();
    const moverOnly = t.stateHash(["engineTestMover"]);
    const [rock] = t.find({ name: "rock" });
    t.set(rock, "transform", { position: { y: 1 } });
    assert(t.stateHash() !== before, "a changed float changes the hash");
    assertEquals(t.stateHash(["engineTestMover"]), moverOnly, "unrelated Components excluded");
    assert(isToyArtError(assertThrows(() => t.stateHash(["transfrom"])), "TAE1001"));
  });
});

Deno.test("raycast returns JSON with World Positions; physicsDebug toggles physics.debugView", async () => {
  const game = createGame({
    headless: true,
    level: defineLevel({ name: "ray", entities: [slab] }),
  });
  try {
    await game.start();
    await game.loadAutomation();
    const t = await game.loadAutomation();
    const hit = t.raycast([1, 5, 2], [0, -2, 0], 10);
    assert(hit !== null);
    assertEquals(JSON.parse(JSON.stringify(hit)), hit);
    assertEquals(hit.entity, t.find({ name: "slab" })[0]);
    assertAlmostEquals(hit.distance, 5, 1e-4);
    assertAlmostEquals(hit.point[0], 1, 1e-4);
    assertAlmostEquals(hit.point[1], 0, 1e-4);
    assertAlmostEquals(hit.point[2], 2, 1e-4);
    assertAlmostEquals(hit.normal[1], 1, 1e-4);
    assertEquals(t.raycast([1, 5, 2], [0, -1, 0], 10, ["prop"]), null, "layer filter");
    assertEquals(t.raycast([1, 5, 2], [0, 1, 0], 10), null);
    assert(isToyArtError(assertThrows(() => t.raycast([0, 0, 0], [0, 0, 0], 1)), "TAE6301"));
    assert(
      isToyArtError(assertThrows(() => t.raycast([0, 5, 0], [0, -1, 0], 9, ["wrld"])), "TAE6101"),
    );

    assertEquals(t.physicsDebug(), false);
    assertEquals(t.physicsDebug(true), true);
    assertEquals(game.physics.debugView, true);
    assertEquals(t.physicsDebug(false), false);
  } finally {
    game.stop();
    setLogLevel("*", "info");
  }
});

Deno.test("input recording round trip and replay through automation", async () => {
  await withGame(async (game) => {
    const t = await game.loadAutomation();
    t.input.startRecording({ note: "automation" });
    t.input.setAxis("move", { x: 1, y: 0 }, { ticks: 3 });
    t.input.press("jump", { ticks: 1 });
    t.step(5);
    const recording = t.input.stopRecording();
    assertEquals(JSON.parse(JSON.stringify(recording)), recording);
    assertEquals(recording.format, "toyart-input-recording");
    assertEquals(recording.ticks, 5);
    assertEquals(recording.meta.note, "automation");
    assert(isToyArtError(assertThrows(() => t.input.stopRecording()), "TAE3007"));

    assertEquals(t.input.replaying(), false);
    t.input.replay(recording);
    assertEquals(t.input.replaying(), true);
    t.step(1);
    assertEquals(game.input.axis("move").x, 1, "the replay drives the latched input");
    assertEquals(game.input.pressed("jump"), true);
    t.step(5);
    assertEquals(t.input.replaying(), false);
  });
});

Deno.test("haptics.lastPlay reports the last accepted effect as JSON", async () => {
  await withGame(async (game) => {
    const t = await game.loadAutomation();
    assertEquals(t.haptics.lastPlay(), null);
    t.step(3);
    game.haptics.play("thud");
    assertEquals(t.haptics.lastPlay(), { effect: "thud", tick: 3, slot: null });
    game.haptics.play({ strong: 0.2, weak: 0.1, durationMs: 50 });
    assertEquals(t.haptics.lastPlay(), { effect: "custom", tick: 3, slot: null });
  });
});

Deno.test("pixelStats: mean and spread of luma, distinct 5-bit colors", () => {
  const flat = pixelStats({ width: 2, height: 2, rgba: new Uint8Array(4 * 4).fill(255) });
  assertAlmostEquals(flat.meanLuma, 255, 1e-9);
  assertAlmostEquals(flat.lumaStdDev, 0, 1e-6);
  assertEquals(flat.distinctColors, 1);
  // Two black and two white pixels; 0 and 7 differ only below 5 bits.
  const rgba = new Uint8Array([0, 0, 0, 255, 7, 7, 7, 255, 255, 255, 255, 255, 255, 255, 255, 255]);
  const stats = pixelStats({ width: 2, height: 2, rgba });
  assertEquals(stats.distinctColors, 2);
  assertAlmostEquals(stats.meanLuma, (7 + 255 * 2) / 4, 1e-9);
  assert(stats.lumaStdDev > 120);
});
