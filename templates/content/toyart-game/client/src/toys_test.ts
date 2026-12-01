/**
 * Headless tests of the toy boxes and the toy car, offline (no Room): the Player grabs a box with
 * E, carries it, throws it with Q, and the car drives its circle.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createGame, type Entity, type HeadlessGame, teleport } from "@toyart/engine";
import { gameProject } from "../toyart.project.ts";

async function startGame(): Promise<HeadlessGame> {
  const game = createGame({ headless: true, project: gameProject });
  await game.start();
  return game;
}

function entityByUid(game: HeadlessGame, uid: string): Entity {
  const id = game.world.resource("stableIds").get(uid);
  const entity = id === undefined ? undefined : game.world.get(id);
  assert(entity !== undefined, `the Level has an Entity with the Stable ID ${uid}`);
  return entity;
}

Deno.test("the playroom Level has two toy boxes, a toy car and a spawn point", async () => {
  const game = await startGame();
  assertEquals(game.world.query({ with: ["toyBox"] }).entities.length, 2);
  assertEquals(game.world.query({ with: ["toyCar"] }).entities.length, 1);
  assertEquals(entityByUid(game, "spawn").spawnPoint?.name, "default");
  assertEquals(entityByUid(game, "toy-box-1").networked?.transferable, true);
  game.stop();
});

Deno.test("E grabs the nearest toy box and carries it in front of the Player", async () => {
  const game = await startGame();
  const player = entityByUid(game, "player");
  const box = entityByUid(game, "toy-box-2"); // at x 1.5, z 0.5
  teleport(game.world, player.id, { x: 1.5, y: 0.5, z: 1.5 });
  game.step(5);

  game.input.press("interact", { ticks: 1 });
  game.step(40);

  assertEquals(game.world.resource("carry").held, box.id);
  const at = box.transform!.position;
  assert(at.y > 0.5, `the carried box is lifted (y ${at.y})`);
  game.stop();
});

Deno.test("Q throws the carried box forward and lets go of it", async () => {
  const game = await startGame();
  const player = entityByUid(game, "player");
  const box = entityByUid(game, "toy-box-2");
  teleport(game.world, player.id, { x: 1.5, y: 0.5, z: 1.5 });
  game.step(5);
  game.input.press("interact", { ticks: 1 });
  game.step(30);
  const before = box.transform!.position.z;

  game.input.press("throwToy", { ticks: 1 });
  game.step(20);

  assertEquals(game.world.resource("carry").held, null);
  // The Player faces -Z (yaw 0): the box flies that way.
  assert(
    box.transform!.position.z < before - 0.5,
    `thrown from z ${before} to ${box.transform!.position.z}`,
  );
  game.stop();
});

Deno.test("E with no toy box in reach grabs nothing", async () => {
  const game = await startGame();
  game.input.press("interact", { ticks: 1 });
  game.step(5);
  assertEquals(game.world.resource("carry").held, null);
  game.stop();
});

Deno.test("the toy car drives around its circle", async () => {
  const game = await startGame();
  const car = entityByUid(game, "toy-car");
  const loop = car.toyCar!;
  const start = { ...car.transform!.position };

  game.step(60);

  const at = car.transform!.position;
  assertAlmostEquals(Math.hypot(at.x - loop.centerX, at.z - loop.centerZ), loop.radius, 0.05);
  assert(Math.hypot(at.x - start.x, at.z - start.z) > 0.5, "the car moved");
  game.stop();
});
