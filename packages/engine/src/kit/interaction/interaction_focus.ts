/**
 * The `interactionFocus` Resource (M16 contract §4): the focused interactable per Local Player
 * slot, written by `kitInteraction.focus` each Tick (Tick state; the prompts read it in Frames).
 *
 * @module
 */

import { defineResource, type EntityId } from "@toyart/core";

/** Resource "interactionFocus": the interactable each Local Player's Character focuses. */
export interface InteractionFocus {
  /** The focused interactable of `slot` (0–3), or null. */
  focus(slot: number): EntityId | null;
}

declare module "@toyart/core" {
  interface ResourceTypes {
    /** M16 §4: the focused interactable per Local Player slot. */
    interactionFocus: InteractionFocus;
  }
}

/** The implementation behind the Resource: one entry per slot (kit-internal `set`). */
export class InteractionFocusState implements InteractionFocus {
  readonly #focus: (EntityId | null)[] = [null, null, null, null];

  focus(slot: number): EntityId | null {
    return this.#focus[slot] ?? null;
  }

  /** Sets the focus of `slot` (Tick phases). */
  set(slot: number, entity: EntityId | null): void {
    if (slot >= 0 && slot < this.#focus.length) this.#focus[slot] = entity;
  }
}

/** Resource "interactionFocus" (registered by the kit's interaction Plugin). */
export const InteractionFocusResource = defineResource("interactionFocus", {
  doc:
    "The interactable each Local Player's Character focuses (the nearest enabled one in range), per slot; written every Tick.",
  create: (): InteractionFocus => new InteractionFocusState(),
});
