/**
 * Subscriptions of a kit feature to the linked Game handle (`game.actions.onEvent`,
 * `game.room.onEntityMessage`). Plugin setup runs before `createGame` fills the `gameLink`
 * Resource, so a feature subscribes from its first Tick System run instead and re-subscribes when
 * the linked handle changes; `dispose` (Plugin teardown) unsubscribes.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { GameBase } from "../../game.ts";
import { linkedGame } from "../../game_link.ts";

/** One feature's subscriptions to the linked Game of one World. */
export class LinkedSubscriptions {
  #game: GameBase | null = null;
  #stops: (() => void)[] = [];

  /**
   * The linked Game; when it differs from the last call, the old subscriptions end and
   * `subscribe(game)` runs. Allocation-free while the Game stays the same.
   */
  sync(world: World, subscribe: (game: GameBase) => (() => void)[]): GameBase | null {
    const game = linkedGame(world);
    if (game === this.#game) return game;
    this.dispose();
    this.#game = game;
    if (game !== null) this.#stops = subscribe(game);
    return game;
  }

  /** Ends every subscription. */
  dispose(): void {
    for (const stop of this.#stops) stop();
    this.#stops = [];
    this.#game = null;
  }
}
