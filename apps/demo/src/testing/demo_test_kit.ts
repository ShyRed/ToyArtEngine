/**
 * Helpers for the demo's headless tests: start a Game on the demo project (the same Project
 * Definition, content files and Level documents the page uses), find Entities by Stable ID, step
 * until something happens. Tests drive the Player only through injected input (and `teleport` to
 * skip the walk between two checks), exactly as a Player or an AI agent would.
 *
 * @module
 */

import { assert } from "@std/assert";
import { createGame, type Entity, type HeadlessGame, type Plugin, type Vec3 } from "@toyart/engine";
import { demoProject } from "../../toyart.project.ts";

/** The demo's Level Asset IDs. */
export type DemoLevelId = "level.tabletop" | "level.shelf-one" | "level.windowsill";

/**
 * Index of the `action` layer (hurt, victory, interact, talk) in `animatorPose.layers` of the
 * engine's Toy Figure graph `anim.toy-figure` (layers: locomotion, carry, action).
 */
export const TOY_FIGURE_ACTION_LAYER = 2;

/**
 * A headless demo Game on `demoProject`, started on `level` (its documents loaded from
 * `content/`, Rapier loaded, the Level settled). Extra `plugins` (test recorders, the HUD) come
 * after the project's. The caller stops it.
 */
export async function startDemo(
  level: DemoLevelId = "level.tabletop",
  plugins: readonly Plugin[] = [],
): Promise<HeadlessGame> {
  const game = createGame({ headless: true, project: demoProject, level, plugins: [...plugins] });
  await game.start();
  return game;
}

/** The live Entity with Stable ID `uid` (a Level entry id such as "player" or "book-stack"). */
export function entityByUid(game: HeadlessGame, uid: string): Entity | undefined {
  const id = game.world.resource("stableIds").get(uid);
  return id === undefined ? undefined : game.world.get(id);
}

/** The Player of the current Level (Stable ID `player`); fails the test when missing. */
export function playerOf(game: HeadlessGame): Entity {
  const player = entityByUid(game, "player");
  assert(player?.transform !== undefined, "the Level spawns an Entity with the Stable ID player");
  assert(player.characterState !== undefined, "the player has a Character Controller");
  return player;
}

/** The Player's World Position (a live object: read it, do not keep it). */
export function playerPosition(game: HeadlessGame): Readonly<Vec3> {
  return playerOf(game).transform!.position;
}

/**
 * Steps one Tick at a time (through `stepAsync`, so a Level switch that waits for its documents is
 * awaited) until `done()` is true; fails the test after `maxTicks` Ticks. Returns the number of
 * Ticks it ran.
 */
export async function stepUntil(
  game: HeadlessGame,
  done: () => boolean,
  maxTicks: number,
  what = "the condition",
): Promise<number> {
  for (let ticks = 0; ticks < maxTicks; ticks++) {
    if (done()) return ticks;
    await game.stepAsync(1);
  }
  assert(done(), `${what} did not happen within ${maxTicks} Ticks`);
  return maxTicks;
}

/** Stable IDs of every gear collected so far (sorted), from the `progress` Resource. */
export function collectedGears(game: HeadlessGame): string[] {
  return [...game.world.resource("progress").collected].sort();
}

/** Stable IDs of the gears present in the current Level (sorted). */
export function gearsInLevel(game: HeadlessGame): string[] {
  return game.world.query({ with: ["gear", "uid"] }).entities.map((gear) => gear.uid.value)
    .sort();
}
