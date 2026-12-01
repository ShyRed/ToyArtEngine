/**
 * `game.room.onEntityMessage` before and after the World exists (M10 contract §13.1): a Game may
 * register its Entity message handlers while `createGame` runs, before the realtime glue is
 * attached to the World; those registrations wait and register with `@toyart/net`'s
 * `onEntityMessage` once the World is attached. Handlers registered later register at once.
 *
 * Internal module.
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";
import { type EntityMessageDescriptor, onEntityMessage } from "@toyart/net";

/** Entity message registrations of one Game. */
export class EntityMessageHandlers {
  readonly #pending: (() => void)[] = [];
  #world: World | null = null;

  /** Registers `handler`; returns the unsubscribe function (it also cancels a waiting one). */
  register<T>(
    message: EntityMessageDescriptor<T>,
    handler: (world: World, entity: EntityId, payload: T, fromPlayerId: number) => void,
  ): () => void {
    if (this.#world !== null) return onEntityMessage(this.#world, message, handler);
    let unsubscribe: (() => void) | null = null;
    let cancelled = false;
    this.#pending.push(() => {
      if (!cancelled && this.#world !== null) {
        unsubscribe = onEntityMessage(this.#world, message, handler);
      }
    });
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }

  /** The World exists: registers the waiting handlers. */
  attach(world: World): void {
    this.#world = world;
    for (const register of this.#pending.splice(0)) register();
  }
}
