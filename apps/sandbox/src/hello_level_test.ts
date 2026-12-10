/**
 * Headless tests of the sandbox (§12.5, §13 and §14.1 of the M01 contract): the move Axis drives the
 * toy, the printed System order, TAE1001 for an unregistered Component, and determinism; plus the
 * M02 Perspective rule (§11.1): Digit1 after the platformer course restores `topDown`.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { createGame, isToyArtError, ToyArtError } from "@toyart/engine";
import { hello } from "./hello_plugin.ts";
import { helloLevel } from "./hello_level.ts";
import { sandboxLevels } from "./levels/levels_by_name.ts";
import { sandboxInputOptions } from "./sandbox_input.ts";
import { sandboxPlugins } from "./sandbox_plugins.ts";

Deno.test("holding the move Axis right for 60 Ticks moves the toy 4 m", async () => {
  const game = createGame({ headless: true, plugins: [hello], level: helloLevel });
  await game.start();
  await game.loadAutomation();
  const toy = game.world.query({ with: ["player", "transform"] }).single();
  assert(toy, "the hello Level spawns exactly one Player toy");
  const startX = toy.transform.position.x;

  game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 60 });
  game.step(60);

  assertEquals(game.time.tick, 60);
  assertAlmostEquals(toy.transform.position.x - startX, 4, 1e-9); // 4 m/s × 60 × (1/60) s
  assertEquals(game.world.resource("board").props, 5);
  game.stop();
});

Deno.test("the hello Level spawns the §13 Entities", async () => {
  const game = createGame({ headless: true, plugins: [hello], level: helloLevel });
  await game.start();
  await game.loadAutomation();
  const names = game.automation!.find({ with: ["name"] })
    .map((id) => (game.automation!.get(id, "name") as { value: string }).value);
  assertEquals(names, ["ground", "block", "ball", "drum", "cone", "ring", "lamp", "toy", "camera"]);
  assertEquals(game.automation!.find({ with: ["prop", "tweens"] }).length, 5);
  const [camera] = game.automation!.find({ name: "camera" });
  const [toy] = game.automation!.find({ name: "toy" });
  assertEquals((game.automation!.get(camera, "camera") as { follow: number }).follow, toy);
  game.stop();
});

// The M05 §16.2 headless table plus world.levelSettings and engine.levelFellOut (M08 §13.1) and
// world.spatialIndex (M10 §7.2), engine.kitColliders (M11 §12.4), engine.criticalHold and
// engine.criticalContent (M12 §13.1, §13.4), engine.audioImpacts, audio.sources and audio.frame
// (M14 §16.3; the audio Plugin runs headless, engine.audioListener and engine.audioCues are browser
// only), audio.musicTime (M15 §11.2, headless it keeps musicTime silent), engine.targetAssistFace
// and engine.targetAssistAim (M18 §12.6): the M04 §14.2 table (the M03 §11.1 table plus engine.levelPortals
// and animation.animator) plus ui.navigation, ui.flush and engine.settingsSave, without the browser
// rows (render.*, engine.overlay). The table's sandboxReference.scheduledBursts
// row belongs to the sandboxReference Plugin (stream Q), which this Game does not register;
// style.debugDraw is registered headless too and prints although headless never runs it.
Deno.test("headless printSystems() matches the M05 §16.2 table", () => {
  const game = createGame({ headless: true, plugins: [hello], level: helloLevel });
  assertEquals(
    game.printSystems(),
    [
      "phase       #   system                     plugin     after / before",
      "input       1   input.poll                 input",
      "input       2   audio.musicTime            audio",
      "input       3   ui.navigation              ui         after input.poll",
      "preTick     1   engine.recenter            engine     before input.latch",
      "preTick     2   input.latch                input",
      "tick        1   engine.cameraControl       engine",
      "tick        2   engine.playerIntent        engine     after engine.cameraControl",
      "tick        3   engine.targetAssistFace    engine     after engine.playerIntent",
      "tick        4   hello.move                 hello",
      "tick        5   hello.bump                 hello      after hello.move",
      "tick        6   hello.hop                  hello",
      "tick        7   physics.sync               physics",
      "tick        8   physics.controllers        physics    after physics.sync",
      "tick        9   physics.step               physics    after physics.controllers",
      "postTick    1   physics.writeback          physics",
      "postTick    2   physics.debugDraw          physics    after physics.writeback",
      "postTick    3   world.levelSettings        world      after physicsWriteback, before core.hierarchy",
      "postTick    4   world.spatialIndex         world      after physicsWriteback",
      "postTick    5   engine.cameraZones         engine     after physicsWriteback",
      "postTick    6   engine.levelPortals        engine     after physicsWriteback, before engine.feelTriggers",
      "postTick    7   engine.feelTriggers        engine     after physicsWriteback, before style.evaluate",
      "postTick    8   style.evaluate             style      after physicsWriteback, before animation",
      "postTick    9   engine.levelFellOut        engine     after world.levelSettings, before core.hierarchy",
      "postTick    10  engine.toyFigures          engine",
      "postTick    11  engine.toyFigureMotion     engine     before animation.animator",
      "postTick    12  engine.criticalHold        engine     after physicsWriteback, before core.hierarchy",
      "postTick    13  engine.openWorldHold       engine     after physicsWriteback, before core.hierarchy",
      "postTick    14  engine.audioImpacts        engine     after physicsWriteback",
      "postTick    15  hello.squashOnBump         hello      before animation.tweens",
      "postTick    16  animation.tweens           animation  after physicsWriteback, before core.hierarchy",
      "postTick    17  animation.animator         animation  after animation.tweens, before animation.feel",
      "postTick    18  animation.feel             animation  after animation.tweens, before core.hierarchy",
      "postTick    19  core.hierarchy             core",
      "postTick    20  animation.faceExpression   animation  after animation.animator",
      "postTick    21  engine.targetAssistAim     engine     after core.hierarchy",
      "preRender   1   audio.sources              audio",
      "preRender   2   audio.frame                audio      after audio.sources",
      "preRender   3   style.debugDraw            style",
      "preRender   4   physics.debugHeld          physics",
      "postRender  1   input.haptics              input",
      "postRender  2   ui.flush                   ui         after input.haptics",
      "postRender  3   engine.settingsSave        engine     after ui.flush",
      "postRender  4   engine.openWorldStreaming  engine     after engine.settingsSave, before engine.criticalContent",
      "postRender  5   engine.criticalContent     engine     after engine.settingsSave, before engine.kitColliders",
      "postRender  6   engine.kitColliders        engine     after engine.settingsSave",
    ].join("\n") + "\n",
  );
  game.stop();
});

Deno.test("driving into a prop emits propBumped and squashes the prop", async () => {
  const game = createGame({ headless: true, plugins: [hello], level: helloLevel });
  await game.start();
  await game.loadAutomation();
  const reader = game.events.reader("propBumped");
  const [ring] = game.automation!.find({ name: "ring" });
  // The ring is 5 m in front of the toy (-Z, "up"); 4 m/s for 75 Ticks covers 5 m.
  game.input.setAxis("move", { x: 0, y: 1 }, { ticks: 75 });
  game.step(75);
  const bumps = [...reader.read()];
  assertEquals(bumps.length, 1);
  assertEquals(bumps[0].prop, ring);
  assertEquals(bumps[0].speed, 4, "full Axis × 4 m/s top speed");
  assertEquals((game.automation!.get(ring, "prop") as { touching: boolean }).touching, true);
  const tweens = game.automation!.get(ring, "tweens") as { list: { path: string }[] };
  assert(tweens.list.some((t) => t.path === "mesh.offset.scale.y"), JSON.stringify(tweens));
  game.stop();
});

Deno.test("a half-tilted move Axis reports half the top speed in propBumped", async () => {
  const game = createGame({ headless: true, plugins: [hello], level: helloLevel });
  await game.start();
  await game.loadAutomation();
  const reader = game.events.reader("propBumped");
  game.input.setAxis("move", { x: 0, y: 0.5 }, { ticks: 150 });
  game.step(150);
  const bumps = [...reader.read()];
  assertEquals(bumps.map((bump) => bump.speed), [2]);
  game.stop();
});

Deno.test("pressing jump again mid-hop restarts the hop and the toy lands on the board", async () => {
  const game = createGame({ headless: true, plugins: [hello], level: helloLevel });
  await game.start();
  await game.loadAutomation();
  const toy = game.world.query({ with: ["player", "mesh"] }).single();
  assert(toy);
  game.input.press("jump", { ticks: 1 });
  game.step(6);
  assert(toy.mesh.offset.position.y > 0.3, "mid-air");
  game.input.press("jump", { ticks: 1 });
  game.step(120);
  assertEquals(toy.mesh.offset.position.y, 0);
  assertEquals(toy.tweens?.list.filter((t) => t.tag === "hop"), []);
  game.stop();
});

Deno.test("spawning an unregistered Component throws TAE1001 with a fix hint", () => {
  const game = createGame({ headless: true }); // the hello Plugin is not registered
  const error = assertThrows(() => game.world.spawn({ mover: { speed: 1 } }), ToyArtError);
  assert(isToyArtError(error, "TAE1001"));
  assert(error.fix.includes("components"));
  game.stop();
});

Deno.test("the same Seed gives bit-identical state", async () => {
  const run = async () => {
    const game = createGame({ headless: true, plugins: [hello], level: helloLevel, seed: 99 });
    await game.start();
    await game.loadAutomation();
    game.input.setAxis("move", { x: 0.6, y: 0.8 }, { ticks: 90 });
    game.step(120);
    const state = game.automation!.find({ with: ["mesh"] }).map((id) =>
      game.automation!.entity(id)
    );
    game.stop();
    return state;
  };
  assertEquals(await run(), await run());
});

Deno.test("Digit1 after the platformer course loads hello and restores the topDown Perspective", async () => {
  const game = createGame({
    headless: true,
    plugins: sandboxPlugins,
    input: sandboxInputOptions,
    level: sandboxLevels.platformerCourse,
  });
  await game.start();
  await game.loadAutomation();
  assertEquals(game.world.resource("perspective").current, "sideScroller");
  game.input.press("levelHello", { ticks: 1 }); // the Action bound to Digit1
  game.step(1);
  assertEquals(game.world.resource("level").current, "hello");
  assertEquals(game.world.resource("perspective").current, "topDown");
  assert(game.world.findByName("toy"), "the hello Level spawned its toy");
  assertEquals(game.world.findByName("player"), undefined, "the course is gone");
  game.stop();
});
