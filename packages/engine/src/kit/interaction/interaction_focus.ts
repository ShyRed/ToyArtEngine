/**
 * The `interactionFocus` Resource's type (M16 contract §4): the focused interactable per Local
 * Player slot, written by `kitInteraction.focus` each Tick.
 *
 * @module
 */

import type { EntityId } from "@toyart/core";

/** Resource "interactionFocus": the interactable each Local Player's Character focuses. */
export interface InteractionFocus {
  /** The focused interactable of `slot` (0–3), or null. */
  focus(slot: number): EntityId | null;
}
