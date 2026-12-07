/**
 * The internal Resource `gameLink` (M16 contract §2.2): the Game handle of the World's Game, so the
 * opt-in entries (`@toyart/engine/kit`, `/screens`, `/testing`) reach `game.actions`, `game.room`,
 * `game.ui`, `game.audio`, `game.critical` and `game.settings` from Systems that only get the World.
 * `createGame` fills it right after the handle exists; Simulations built without `createGame`
 * (core tests) keep `game` null. Not exported from `mod.ts`.
 *
 * @module
 */

import { defineResource, type World } from "@toyart/core";
import type { GameBase } from "./game.ts";

/** The value of the `gameLink` Resource. */
export interface GameLink {
  /** The Game handle, or null before `createGame` returned (and outside `createGame`). */
  game: GameBase | null;
}

declare module "@toyart/core" {
  interface ResourceTypes {
    /** Internal (M16 §2.2): the Game handle for the opt-in engine entries. */
    gameLink: GameLink;
  }
}

/** Resource "gameLink": the Game handle of this World's Game (internal). */
export const GameLinkResource = defineResource("gameLink", {
  doc:
    "Internal: the Game handle of this World's Game, for the opt-in engine entries (kit, screens, testing).",
  create: (): GameLink => ({ game: null }),
});

/** The Game handle linked to `world`, or null (no `gameLink` Resource, or not filled yet). */
export function linkedGame(world: World): GameBase | null {
  // A plain loop: kit Systems call this per Entity per Tick and must not allocate (PERF-05).
  const resources = world.registry.resources();
  for (let i = 0; i < resources.length; i++) {
    if (resources[i].name === "gameLink") return world.resource("gameLink").game;
  }
  return null;
}
