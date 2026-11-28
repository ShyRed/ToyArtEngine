/**
 * Headless tests of Plugin "sandboxPhysics" (M02 contract §11.1): Level switching on the level
 * Actions, gear pickup, the landing rumble, the toy-bin bumper and the respawn.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createGame, defineLevel, type SpawnData, teleport } from "@toyart/engine";
import { startSandboxGame } from "../recordings/make_recordings.ts";
import { gear } from "./levels/block_kit.ts";
import { COURSE } from "./levels/platformer_course.ts";
import { sandboxInputOptions } from "./sandbox_input.ts";
import { sandboxPlugins } from "./sandbox_plugins.ts";

const GROUND: SpawnData = {
  name: { value: "ground" },
  transform: { position: { x: 0, y: -0.5, z: 0 } },
  collider: { shape: { kind: "box", size: { x: 40, y: 1, z: 3 } } },
};

/** A side-scroller test Level with a Player at (0, y) and extra Entities. */
async function startTestLevel(playerY: number, extra: SpawnData[] = []) {
  const game = createGame({
    headless: true,
    plugins: sandboxPlugins,
    input: sandboxInputOptions,
    level: defineLevel({
      name: "sandboxPhysicsTest",
      perspective: "sideScroller",
      entities: [
        GROUND,
        {
          name: { value: "player" },
          transform: { position: { x: 0, y: playerY, z: 0 } },
          characterController: { movement: { mode: "platformer" } },
          playerInput: {},
          respawn: { position: { x: -3, y: 0.5, z: 0 }, belowY: -10 },
        },
        ...extra,
      ],
    }),
  });
  await game.start();
  return game;
}

Deno.test("the level Actions switch Levels at the next Tick boundary", async () => {
  const game = await startSandboxGame("platformerCourse");
  const level = game.world.resource("level");
  game.input.press("levelYard", { ticks: 1 });
  game.step(1);
  assertEquals(level.current, "topdownYard");
  assertEquals(game.world.resource("perspective").current, "topDown");
  game.input.press("levelPark", { ticks: 1 });
  game.step(1);
  assertEquals([level.current, game.world.resource("perspective").current], [
    "thirdpersonPark",
    "full3d",
  ]);
  game.input.press("levelPlatformer", { ticks: 1 });
  game.step(1);
  assertEquals([level.current, game.world.resource("perspective").current], [
    "platformerCourse",
    "sideScroller",
  ]);
  game.stop();
});

Deno.test("a Player touching a gear collects it with a haptic tick", async () => {
  const game = await startTestLevel(0.5, [gear("testGear", { x: 2, y: 0.6, z: 0 })]);
  game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 30 });
  game.step(30);
  assertEquals(game.world.findByName("testGear"), undefined, "the gear was despawned");
  assertEquals(game.world.resource("sandboxProgress").gears, 1);
  assertEquals(game.haptics.lastPlay?.effect, "tick");
  game.stop();
});

Deno.test("a landing faster than 4 m/s plays the haptic thud; a small drop does not", async () => {
  const high = await startTestLevel(3);
  high.step(60);
  assertEquals(high.haptics.lastPlay?.effect, "thud");
  high.stop();
  const low = await startTestLevel(0.6);
  low.step(60);
  assertEquals(low.haptics.lastPlay, null);
  low.stop();
});

Deno.test("a Player below respawn.belowY is teleported back to its respawn point", async () => {
  const game = await startTestLevel(-9.5); // falls below -10 within 12 Ticks
  game.step(30);
  const player = game.world.findByName("player")!;
  // Within KCC contact noise of the respawn x (the landing move starts from the respawn pose).
  assertAlmostEquals(player.transform!.position.x, -3, 1e-3);
  assert(player.transform!.position.y > -1, `respawned at y ${player.transform!.position.y}`);
  game.stop();
});

Deno.test("the bumper pushes the toy blocks in the bin", async () => {
  const game = await startSandboxGame("platformerCourse");
  const player = game.world.findByName("player")!;
  teleport(game.world, player.id, { x: COURSE.bumperX, y: 0.5, z: 0 });
  game.step(3);
  assertEquals(game.world.resource("sandboxProgress").bumps, 1);
  const blocks = game.world.query({ with: ["rigidBody"] }).entities
    .filter((entity) => entity.rigidBody.kind === "dynamic");
  const moving = blocks.filter((block) => Math.abs(block.rigidBody.velocity.y) > 0.5).length;
  assert(moving > blocks.length / 2, `${moving} of ${blocks.length} blocks were pushed`);
  game.stop();
});
