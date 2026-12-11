/**
 * `game.room.inventory` over the realtime client (GPK-08, M10 contract §9, §13.1): the slots of the
 * last `InventoryChanged` event (the server sends the whole inventory after a join, after each
 * `LevelStart` and after every change), emptied when the client leaves its Room. `move` and
 * `discard` call the built-in Game Actions `InventoryMove` and `InventoryDiscard`; the slots change
 * when the server's event arrives, not when the call resolves.
 *
 * Internal module.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import {
  InventoryChanged,
  type InventoryChangedEvent,
  InventoryDiscard,
  InventoryMove,
  type InventorySlot,
  type RealtimeClient,
} from "@toyart/net";
import type { GameActions } from "./game_actions.ts";
import type { InventoryView } from "./room_extras.ts";

const NO_SLOTS: readonly InventorySlot[] = /* @__PURE__ */ Object.freeze([]);

/** The inventory of this Player in the current Room. */
export class RealtimeInventoryView implements InventoryView {
  readonly #actions: GameActions;
  readonly #listeners = new Set<(view: InventoryView) => void>();
  readonly #unsubscribe: (() => void)[];
  readonly #log = getLogger("net");
  #slots: readonly InventorySlot[] = NO_SLOTS;
  #revision = 0;

  /** Listens to `client`; changes go through `actions` (so they count as pending). */
  constructor(client: RealtimeClient, actions: GameActions) {
    this.#actions = actions;
    this.#unsubscribe = [
      client.onEvent(InventoryChanged, (event) => this.#apply(event)),
      client.on("RoomLeft", () => this.#apply({ revision: 0, slots: [] })),
    ];
  }

  get slots(): readonly InventorySlot[] {
    return this.#slots;
  }

  get revision(): number {
    return this.#revision;
  }

  count(itemId: string): number {
    let total = 0;
    for (const slot of this.#slots) if (slot.itemId === itemId) total += slot.count;
    return total;
  }

  async move(fromSlot: number, toSlot: number, count: number): Promise<void> {
    await this.#actions.call(InventoryMove, { fromSlot, toSlot, count });
  }

  async discard(slot: number, count: number): Promise<void> {
    await this.#actions.call(InventoryDiscard, { slot, count });
  }

  onChange(listener: (view: InventoryView) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Stops listening to the client. */
  dispose(): void {
    for (const unsubscribe of this.#unsubscribe.splice(0)) unsubscribe();
    this.#listeners.clear();
  }

  #apply(event: InventoryChangedEvent): void {
    if (event.revision === this.#revision && event.slots.length === 0 && this.#slots.length === 0) {
      return;
    }
    this.#slots = Object.freeze(event.slots.map((slot) => Object.freeze({ ...slot })));
    this.#revision = event.revision;
    for (const listener of [...this.#listeners]) {
      try {
        listener(this);
      } catch (error) {
        this.#log.error(
          `a game.room.inventory.onChange listener threw: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
  }
}
