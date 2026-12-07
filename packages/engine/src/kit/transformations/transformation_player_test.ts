/**
 * World Transformation Events (M16 contract §15): the document format (problems, TAE9040), the
 * player offline (stages from Tick time, the Flag at stage 0, the length), online (stages from the
 * shared clock, late stages applied at once with shortened style transitions, TAE9041 for `play`),
 * the silent final state of a late join, and the Plugin's events headless.
 *
 * @module
 */

import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { WorldTransformationStarted } from "@toyart/net";
import { createGame } from "../../create_game.ts";
import { defineLevel } from "../../../mod.ts";
import { memoryContent } from "../../testing/memory_content.ts";
import { createFlags, type FlagsResource } from "../flags/flags_resource.ts";
import { createFlagsPlugin } from "../flags/flags_plugin.ts";
import { installFakeOnlineGame } from "../flags/fake_game_link.ts";
import { resolveKitOptions } from "../kit_options.ts";
import type { TransformationEffects } from "./transformation_effects.ts";
import {
  assertValidTransformation,
  transformationLengthS,
  transformationProblems,
} from "./transformation_format.ts";
import { TransformationPlayer } from "./transformation_player.ts";
import { createTransformationsPlugin } from "./transformations_plugin.ts";

const SPRING = {
  type: "worldTransformation",
  formatVersion: 1,
  id: "transformation.spring",
  flag: "springArrived",
  stages: [
    {
      id: "start",
      atS: 0,
      style: { blend: { storybook: 1 }, durationS: 4 },
      music: { intensity: 0.8, layers: { bells: true } },
      sfx: "sfx.chime",
      particles: [{ preset: "confetti", position: [0, 2, 0], count: 64 }],
    },
    {
      id: "bloom",
      atS: 3,
      signals: { gardenOpen: true },
      patches: [{ entity: "tree-1", component: "hidden", remove: true }],
    },
  ],
} as const;

/** Test JSON edited freely by path. */
// deno-lint-ignore no-explicit-any
type Loose = Record<string, any>;

function edited(edit: (document: Loose) => void): Loose {
  const copy = structuredClone(SPRING) as unknown as Loose;
  edit(copy);
  return copy;
}

Deno.test("transformationProblems accepts the contract example and reports problems by path", () => {
  assertEquals(transformationProblems(SPRING), []);
  assertEquals(transformationLengthS(assertValidTransformation(SPRING, SPRING.id)), 3);
  const cases: [string, (d: Loose) => void, string][] = [
    ["decreasing atS", (d) => d.stages[1].atS = -1, "stages[1].atS"],
    ["atS order", (d) => {
      d.stages[0].atS = 5;
    }, "stages[1].atS"],
    ["bad flag", (d) => d.flag = "Spring", "flag"],
    ["no stages", (d) => d.stages = [], "stages"],
    ["too many stages", (d) => {
      d.stages = Array.from({ length: 17 }, (_, i) => ({ id: `s${i}`, atS: i }));
    }, "stages"],
    ["too many bursts", (d) => {
      d.stages[0].particles = Array.from(
        { length: 9 },
        () => ({ preset: "confetti", position: [0, 0, 0] }),
      );
    }, "stages[0].particles"],
    ["patch with both", (d) => d.stages[1].patches[0].data = { x: 1 }, "stages[1].patches[0]"],
    ["bad sound", (d) => d.stages[0].sfx = "chime", "stages[0].sfx"],
    ["bad layer", (d) => d.stages[0].music.layers.bells = 1, "stages[0].music.layers.bells"],
    ["unknown key", (d) => d.stages[0].colour = "red", "stages[0].colour"],
    ["duplicate stage", (d) => d.stages[1].id = "start", "stages[1].id"],
  ];
  for (const [name, edit, path] of cases) {
    const paths = transformationProblems(edited(edit)).map((problem) => problem.path);
    assert(paths.includes(path), `${name}: ${JSON.stringify(paths)}`);
  }
  const error = assertThrows(() => assertValidTransformation(edited((d) => d.flag = 1), "x"));
  assert(isToyArtError(error, "TAE9040"));
});

/** A player over recording effects. */
function testPlayer(options: { online?: boolean; flags?: FlagsResource } = {}) {
  const log: string[] = [];
  const flags = options.flags ?? createFlags();
  const clock = { online: options.online ?? false, nowMs: 0 };
  const effects: TransformationEffects = {
    style: (_spec, durationS) => log.push(`style ${durationS}`),
    music: (music) => log.push(`music ${music.intensity}`),
    sfx: (sound) => log.push(`sfx ${sound}`),
    particles: (burst) => log.push(`particles ${burst.preset}`),
    signal: (name, on) => log.push(`signal ${name}=${on}`),
    patch: (patch) => log.push(`patch ${patch.entity}`),
  };
  const player = new TransformationPlayer({
    online: () => clock.online,
    serverNowMs: () => clock.online ? clock.nowMs : null,
    load: () => Promise.resolve(SPRING),
    flags: () => flags,
    effects,
  });
  return { player, log, flags, clock };
}

Deno.test("offline: stages apply at their atS from Tick time; stage 0 sets the Flag", async () => {
  const { player, log, flags } = testPlayer();
  let finished = false;
  void player.play("transformation.spring" as never).then(() => finished = true);
  await Promise.resolve();
  await Promise.resolve();
  assertEquals(player.active, ["transformation.spring"]);
  const first = player.update(100, 60);
  assertEquals(first.started, [{ id: "transformation.spring", startedTick: 100 }]);
  assertEquals(log, ["style 4", "music 0.8", "sfx sfx.chime", "particles confetti"]);
  assertEquals(flags.get("springArrived"), 1);
  assert(player.applied("transformation.spring"));
  log.length = 0;
  player.update(100 + 179, 60);
  assertEquals(log, [], "2.98 s: bloom not yet");
  const last = player.update(100 + 180, 60);
  assertEquals(log, ["signal gardenOpen=true", "patch tree-1"]);
  assertEquals(last.finished, ["transformation.spring"]);
  await until(() => finished);
  assert(finished);
  assertEquals(player.active, []);
});

Deno.test("online: play rejects TAE9041; a server start applies due stages at once, shortened", async () => {
  const { player, log, clock } = testPlayer({ online: true });
  const error = await assertRejects(() => player.play("transformation.spring" as never));
  assert(isToyArtError(error, "TAE9041"));
  clock.nowMs = 10_000;
  await player.startOnline("transformation.spring", 10_000 - 3500, 42);
  const update = player.update(7, 60);
  assertEquals(update.started, [{ id: "transformation.spring", startedTick: 42 }]);
  assertEquals(log[0], "style 0.5", "4 s transition, 3.5 s late");
  assert(log.includes("patch tree-1"));
  assertEquals(update.finished, ["transformation.spring"]);
});

Deno.test("settle applies the final state silently, once per Level, only when the Flag is set", async () => {
  const { player, log, flags } = testPlayer();
  assertEquals(player.ready(["transformation.spring"], () => {}), false);
  await Promise.resolve();
  await Promise.resolve();
  assert(player.ready(["transformation.spring"], () => {}));
  assertEquals(player.settle(["transformation.spring"]), [], "Flag not set");
  flags.set("springArrived", 1);
  assertEquals(player.settle(["transformation.spring"]), ["transformation.spring"]);
  assertEquals(log, ["style 0", "music 0.8", "signal gardenOpen=true", "patch tree-1"]);
  assertEquals(player.settle(["transformation.spring"]), []);
  player.levelChanged();
  assertEquals(player.settle(["transformation.spring"]), ["transformation.spring"]);
});

Deno.test("a run that crosses a Level change applies its full final state when it finishes", async () => {
  const { player, log } = testPlayer();
  void player.play("transformation.spring" as never);
  await Promise.resolve();
  await Promise.resolve();
  player.update(100, 60); // stage "start" on the old Level
  player.levelChanged();
  assertEquals(player.settle(["transformation.spring"]), [], "still running: not settled");
  log.length = 0;
  const last = player.update(100 + 180, 60);
  assertEquals(last.finished, ["transformation.spring"]);
  assertEquals(log, [
    "signal gardenOpen=true",
    "patch tree-1",
    "style 0",
    "music 0.8",
    "signal gardenOpen=true",
    "patch tree-1",
  ], "bloom as it falls due, then the whole final state for the new Level (silent)");
  assertEquals(player.settle(["transformation.spring"]), [], "settled now");
});

Deno.test("the Plugin sees a reload of the same Level as a Level change", async () => {
  const content = await memoryContent([SPRING]);
  const one = defineLevel({ name: "one" });
  const game = createGame({
    headless: true,
    assets: content.assets,
    level: one,
    plugins: [createFlagsPlugin(), createTransformationsPlugin(resolveKitOptions())],
  });
  await game.start();
  try {
    const player = game.world.resource("transformations") as TransformationPlayer;
    let changes = 0;
    const levelChanged = player.levelChanged.bind(player);
    player.levelChanged = () => {
      changes++;
      levelChanged();
    };
    game.step(2);
    const before = changes;
    await game.loadLevel(one);
    game.step(2);
    assertEquals(changes, before + 1);
  } finally {
    game.stop();
  }
});

/** Waits (macrotasks, at most 100) until `done` holds. */
async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !done(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

async function transformationGame() {
  const content = await memoryContent([SPRING]);
  const game = createGame({
    headless: true,
    assets: content.assets,
    plugins: [createFlagsPlugin(), createTransformationsPlugin(resolveKitOptions())],
  });
  await game.start();
  return game;
}

Deno.test("the Plugin plays offline and emits transformationStarted and transformationFinished", async () => {
  const game = await transformationGame();
  try {
    const started = game.events.reader("transformationStarted");
    const finished = game.events.reader("transformationFinished");
    const transformations = game.world.resource("transformations");
    const done = transformations.play("transformation.spring" as never);
    await until(() => transformations.active.length > 0);
    game.step();
    assertEquals(started.read().map((event) => event.id), ["transformation.spring"]);
    assert(transformations.applied("transformation.spring"));
    game.step(game.time.tickRate * 3);
    await done;
    assertEquals(finished.read().map((event) => event.id), ["transformation.spring"]);
  } finally {
    game.stop();
  }
});

Deno.test("the Plugin follows WorldTransformationStarted on the shared clock online", async () => {
  const game = await transformationGame();
  try {
    const fake = installFakeOnlineGame(game.world, game);
    game.step();
    fake.setOnline(true);
    fake.serverTimeMs = 50_000;
    const started = game.events.reader("transformationStarted");
    fake.emit(WorldTransformationStarted, {
      id: "transformation.spring",
      serverTick: 900,
      startTimeMs: 49_000,
    });
    await until(() => game.world.resource("transformations").active.length > 0);
    game.step();
    assertEquals(started.read(), [{ id: "transformation.spring", startedTick: 900 }]);
    assertEquals(game.world.resource("transformations").active, ["transformation.spring"]);
    fake.serverTimeMs = 52_000;
    game.step();
    assertEquals(game.world.resource("transformations").active, []);
  } finally {
    game.stop();
  }
});
