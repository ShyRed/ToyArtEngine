/**
 * Loading without the Level Script and running it later (M08 §13.3): `{ script: false }` on
 * `loadLevel` and `level.request`, then `runLevelScript` runs it once with the Level's spawn point
 * and places the `atSpawnPoint` Entities it spawned.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { definePlugin, defineSystem, isToyArtError, ToyArtError } from "@toyart/core";
import { createGame, defineLevel } from "@toyart/engine";
import { loadLevel } from "./level_control.ts";
import type { LevelScript } from "./level_scripts.ts";
import { runLevelScript } from "./run_level_script.ts";
import { levelGame, yardLevel } from "./level_test_support.ts";

Deno.test("a document loads without its script; runLevelScript runs it at the spawn point", async () => {
  const spawnPoints: string[] = [];
  const level = yardLevel({ script: "yardScript" });
  const yardScript: LevelScript = (world, ctx) => {
    spawnPoints.push(ctx.spawnPoint);
    world.spawn({ name: { value: "buddy" }, transform: {}, atSpawnPoint: {} });
  };
  const { game } = await levelGame([level], { levelScripts: { yardScript } });
  try {
    const world = game.world;
    const control = world.resource("level");
    control.request("level.yard", { spawnPoint: "door", script: false });
    await control.ready;
    assertEquals(spawnPoints, []);
    assertEquals(world.findByName("buddy"), undefined);
    const player = world.get(world.resource("stableIds").get("player")!)!;
    player.transform!.position.x = 42; // edited after load: the script must not move it back

    runLevelScript(world);
    assertEquals(spawnPoints, ["door"]);
    assertEquals(world.findByName("buddy")!.transform!.position, { x: 5, y: 0.5, z: 5 });
    assertEquals(player.transform!.position.x, 42);
  } finally {
    game.stop();
  }
});

Deno.test("a code Level loads without setup; runLevelScript runs setup once", async () => {
  let setups = 0;
  const game = createGame({ headless: true });
  await game.start();
  try {
    const level = defineLevel({
      name: "codeLevel",
      entities: [{ transform: {} }],
      setup: () => {
        setups++;
      },
    });
    loadLevel(game.world, level, "default", { script: false });
    assertEquals(setups, 0);
    assertEquals(game.world.resource("level").current, "codeLevel");
    runLevelScript(game.world);
    assertEquals(setups, 1);
    loadLevel(game.world, level);
    assertEquals(setups, 2);
  } finally {
    game.stop();
  }
});

Deno.test("runLevelScript inside a phase throws TAE1110", async () => {
  let failure: unknown;
  const game = createGame({
    headless: true,
    plugins: [
      definePlugin({
        name: "scriptInPhase",
        systems: {
          run: defineSystem({
            run(world) {
              try {
                runLevelScript(world);
              } catch (error) {
                failure = error;
              }
            },
          }),
        },
      }),
    ],
  });
  await game.start();
  try {
    game.step(1);
    assert(failure instanceof ToyArtError && isToyArtError(failure, "TAE1110"));
    // Outside a phase, before any Level: nothing to run.
    runLevelScript(game.world);
  } finally {
    game.stop();
  }
});
