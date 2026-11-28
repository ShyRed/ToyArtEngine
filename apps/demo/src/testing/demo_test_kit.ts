/**
 * Helpers for the demo's headless tests: start a Game on a demo Level, find the Player, step until
 * something happens. Tests drive the Player only through injected input (and `teleport` to skip
 * the walk between two checks), exactly as a Player or an AI agent would.
 *
 * @module
 */

import { assert } from "@std/assert";
import {
  createGame,
  type Entity,
  type HeadlessGame,
  type LevelDefinition,
  type Vec3,
} from "@toyart/engine";
import { demoPlugin } from "../demo_plugin.ts";

/** A headless demo Game, started on `level` (Rapier loaded, Level settled). The caller stops it. */
export async function startDemo(level: LevelDefinition): Promise<HeadlessGame> {
  const game = createGame({ headless: true, plugins: [demoPlugin], level });
  await game.start();
  return game;
}

/** The Player of the current Level (the Entity named `player`); fails the test when missing. */
export function playerOf(game: HeadlessGame): Entity {
  const player = game.world.findByName("player");
  assert(player?.transform !== undefined, "the Level spawns an Entity named player");
  assert(player.characterState !== undefined, "the player has a Character Controller");
  return player;
}

/** The Player's World Position (a live object: read it, do not keep it). */
export function playerPosition(game: HeadlessGame): Readonly<Vec3> {
  return playerOf(game).transform!.position;
}

/**
 * Steps one Tick at a time until `done()` is true; fails the test after `maxTicks` Ticks.
 * Returns the number of Ticks it ran.
 */
export function stepUntil(
  game: HeadlessGame,
  done: () => boolean,
  maxTicks: number,
  what = "the condition",
): number {
  for (let ticks = 0; ticks < maxTicks; ticks++) {
    if (done()) return ticks;
    game.step(1);
  }
  assert(done(), `${what} did not happen within ${maxTicks} Ticks`);
  return maxTicks;
}

/** Names of every gear collected so far (sorted), from the `progress` Resource. */
export function collectedGears(game: HeadlessGame): string[] {
  return [...game.world.resource("progress").collected].sort();
}

/** Names of the gears present in the current Level (sorted). */
export function gearsInLevel(game: HeadlessGame): string[] {
  return game.world.query({ with: ["gear", "name"] }).entities.map((gear) => gear.name.value)
    .sort();
}
