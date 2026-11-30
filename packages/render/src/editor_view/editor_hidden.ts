/**
 * Editor hide and lock (M08 contract §15.3, the side-scroller layer tools): Entities the editor
 * hides are neither drawn nor pickable; locked ones are drawn but not pickable. Editor-only derived
 * state: nothing is written to Components, and both sets are replaced as a whole.
 *
 * `render.cull` applies the hidden set (`culling.ts`, together with `hidden` and the layer
 * distances); picking asks {@link EditorVisibility.pickable}.
 *
 * @module
 */

import type { EntityId } from "@toyart/core";

/** The editor-hidden and editor-locked Entity ids of one backend. */
export class EditorVisibility {
  /** Not drawn, not pickable. */
  readonly hidden: Set<EntityId> = new Set();
  /** Drawn, not pickable. */
  readonly locked: Set<EntityId> = new Set();

  /** Replaces the hidden set; [] clears it. */
  setHidden(ids: readonly EntityId[]): void {
    this.hidden.clear();
    for (const id of ids) this.hidden.add(id);
  }

  /** Replaces the locked set; [] clears it. */
  setLocked(ids: readonly EntityId[]): void {
    this.locked.clear();
    for (const id of ids) this.locked.add(id);
  }

  /** False for hidden and locked Entities. */
  pickable(id: EntityId): boolean {
    return !this.hidden.has(id) && !this.locked.has(id);
  }
}
