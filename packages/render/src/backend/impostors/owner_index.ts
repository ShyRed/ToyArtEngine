/**
 * The Owner Index (PERF-15; M23 contract §4.3, ADR 0142): which instances of which Owner Batches
 * draw an Impostor owner, by the owner's `EntityId`. It is kept by `OwnerBatches` itself (adding an
 * owner, removing it and every swap that moves an instance), so the Impostor renderer writes an
 * owner's fade and hidden flag without walking the scene and without reading `userData`.
 *
 * Keyed by `EntityId`, not by Stable ID: Chunk content and spawned Entities have no Stable ID, and
 * despawns and moves arrive by Entity. Three-free; lookups and the per-Frame reads allocate
 * nothing.
 *
 * @module
 */

import type { EntityId } from "@toyart/core";

/** One instance of an owner: instance `index` of `batch`. */
export interface OwnerSlot<B> {
  readonly batch: B;
  /** Changes when a swap moves the instance ({@link OwnerIndex.moved}). */
  index: number;
}

/** No slots (the answer for an owner without any). */
const NO_SLOTS: readonly OwnerSlot<never>[] = Object.freeze([]);

/** Owner Entity → its slots, one per placement instance and part (see the module doc). */
export class OwnerIndex<B> {
  readonly #slots = new Map<EntityId, OwnerSlot<B>[]>();

  /** Owners with at least one slot. */
  get size(): number {
    return this.#slots.size;
  }

  /** True when `owner` has slots. */
  has(owner: EntityId): boolean {
    return this.#slots.has(owner);
  }

  /** The owner's slots (empty when it has none). Allocation-free. */
  slotsOf(owner: EntityId): readonly OwnerSlot<B>[] {
    return this.#slots.get(owner) ?? NO_SLOTS;
  }

  /** Records that instance `index` of `batch` draws `owner`; returns the slot. */
  add(owner: EntityId, batch: B, index: number): OwnerSlot<B> {
    const slot: OwnerSlot<B> = { batch, index };
    const slots = this.#slots.get(owner);
    if (slots === undefined) this.#slots.set(owner, [slot]);
    else slots.push(slot);
    return slot;
  }

  /** Forgets the owner; returns the slots it had (empty when none). */
  remove(owner: EntityId): readonly OwnerSlot<B>[] {
    const slots = this.#slots.get(owner);
    if (slots === undefined) return NO_SLOTS;
    this.#slots.delete(owner);
    return slots;
  }

  /**
   * A swap moved `owner`'s instance in `batch` from index `from` to `to` (the removal of another
   * instance). False when the owner has no such slot.
   */
  moved(owner: EntityId, batch: B, from: number, to: number): boolean {
    const slots = this.#slots.get(owner);
    if (slots === undefined) return false;
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      if (slot.batch === batch && slot.index === from) {
        slot.index = to;
        return true;
      }
    }
    return false;
  }

  /** Forgets every owner. */
  clear(): void {
    this.#slots.clear();
  }
}
