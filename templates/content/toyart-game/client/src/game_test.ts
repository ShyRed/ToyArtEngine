/**
 * Headless tests of the Game: `createGame({ headless: true })` runs the same Project Definition,
 * Level document and Systems as the page, without a browser, renderer or real input. Tests drive
 * the Player with injected input (`game.input`) and step Ticks one by one (`game.step`), so every
 * run is the same. Run them with `deno task test`.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGame, type Entity, type HeadlessGame, teleport } from "@toyart/engine";
import { gameProject } from "../toyart.project.ts";
import { leavingSlot } from "./ui/pause_screen.ts";

/** A headless Game on the Project's first Level, started (documents loaded, physics ready). */
async function startGame(): Promise<HeadlessGame> {
  const game = createGame({ headless: true, project: gameProject });
  await game.start();
  return game;
}

/** The Entity with Stable ID `uid` (a Level entry id such as "player"). */
function entityByUid(game: HeadlessGame, uid: string): Entity {
  const id = game.world.resource("stableIds").get(uid);
  const entity = id === undefined ? undefined : game.world.get(id);
  assert(entity !== undefined, `the Level has an Entity with the Stable ID ${uid}`);
  return entity;
}

Deno.test("the playroom Level loads with the Player and five marbles", async () => {
  const game = await startGame();
  assertEquals(game.world.resource("level").currentId, "level.playroom");
  assert(entityByUid(game, "player").characterController !== undefined);
  const marbles = game.world.resource("marbles");
  assertEquals({ collected: marbles.collected, total: marbles.total }, { collected: 0, total: 5 });
  game.step(10);
  game.stop();
});

Deno.test("the Player collects a marble by walking into it", async () => {
  const game = await startGame();
  const player = entityByUid(game, "player");
  // Marble 1 lies at x = 3, z = 0: start 1.5 m to its left and walk right for half a second.
  teleport(game.world, player.id, { x: 1.5, y: 0.5, z: 0 });
  game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 30 });
  game.step(30);
  assertEquals(game.world.resource("marbles").collected, 1);
  assertEquals(game.world.query({ with: ["marble"] }).entities.length, 4);
  game.stop();
});

Deno.test("the pause Screen's Leave removes Player 2 with local co-op on, and nobody alone", async () => {
  const game = createGame({ headless: true, project: gameProject, localPlayers: { max: 2 } });
  await game.start();
  assertEquals(leavingSlot(game.localPlayers, 0), null, "Player 1 alone: Leave is disabled");
  game.localPlayers.join({ kind: "none" });
  game.step(2);
  assertEquals(leavingSlot(game.localPlayers, 0), 1, "opened by Player 1: Player 2 leaves");
  assertEquals(leavingSlot(game.localPlayers, 1), 1, "opened by Player 2: Player 2 leaves");
  game.stop();
});
