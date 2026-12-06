/**
 * Attaching kit Plugins to the Game handle (M16 contract §2.2): Plugin setup runs before
 * `createGame` filled the `gameLink` Resource, so kit Plugins subscribe to `game.actions`,
 * `game.room` and the other facades from their first System run instead, once per World, and drop
 * the subscriptions when the Plugin is disposed.
 *
 * Internal to the kit.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { GameBase } from "../../game.ts";
import { linkedGame } from "../../game_link.ts";

/** One Plugin's attachment to the Game of each World. */
export interface GameAttachment {
  /** The linked Game, attaching once when it first exists; null before (or without createGame). */
  ensure(world: World): GameBase | null;
  /** Runs the disposers of `world`'s attachment (the Plugin's setup disposer calls it). */
  dispose(world: World): void;
}

/** True inside a Tick phase (events emitted now reach this Tick's later readers). */
export function inTickPhase(world: World): boolean {
  const phase = world.phase;
  return phase === "preTick" || phase === "tick" || phase === "postTick";
}

/**
 * An attachment that calls `attach(game, world)` once per World when the Game handle exists; it
 * returns the disposers to run on dispose.
 */
export function createGameAttachment(
  attach: (game: GameBase, world: World) => readonly (() => void)[],
): GameAttachment {
  const attached = new WeakMap<World, { game: GameBase; disposers: readonly (() => void)[] }>();
  return {
    ensure(world) {
      const current = attached.get(world);
      if (current !== undefined) return current.game;
      const game = linkedGame(world);
      if (game === null) return null;
      attached.set(world, { game, disposers: [] });
      const disposers = attach(game, world);
      attached.set(world, { game, disposers });
      return game;
    },
    dispose(world) {
      const current = attached.get(world);
      if (current === undefined) return;
      attached.delete(world);
      for (const dispose of current.disposers) dispose();
    },
  };
}
