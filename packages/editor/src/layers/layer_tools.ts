/**
 * The side-scroller layer tools' state (EDT-25, M08 §15.3): the active layer new Entities go to,
 * and the locked (drawn, not pickable) and hidden (not drawn in Edit Mode) layers.
 *
 * The state is editor-only: nothing is saved and nothing is undoable. {@link applyLayerVisibility}
 * hands the hidden and locked Entities to the renderer's editor seams.
 *
 * @module
 */

import { type ReadonlySignal, signal } from "@preact/signals";
import type { Entity, World } from "@toyart/core";
import type { EntityDocument } from "@toyart/world";
import type { ContentRendererLike } from "../save/seams.ts";
import { GAMEPLAY_LAYER, LAYER_DEPTHS, layerOfEntity, placeOnLayer } from "./layer_depths.ts";

/** The layer tools of one editor session. */
export interface LayerTools {
  /** The layer new and dragged-in Entities are placed on. */
  readonly active: ReadonlySignal<number>;
  readonly locked: ReadonlySignal<ReadonlySet<number>>;
  readonly hidden: ReadonlySignal<ReadonlySet<number>>;
  setActive(layer: number): void;
  toggleLocked(layer: number): void;
  toggleHidden(layer: number): void;
  /** `entry` placed on the active layer. */
  place(entry: EntityDocument): EntityDocument;
}

/** Throws for a layer outside L0..L6 (a caller bug). */
function checkLayer(layer: number): void {
  if (!Number.isInteger(layer) || layer < 0 || layer >= LAYER_DEPTHS.length) {
    throw new RangeError(`layer ${layer} is not one of L0..L${LAYER_DEPTHS.length - 1}`);
  }
}

/** A toggled copy of a set. */
function toggled(set: ReadonlySet<number>, layer: number): ReadonlySet<number> {
  const next = new Set(set);
  if (next.has(layer)) next.delete(layer);
  else next.add(layer);
  return next;
}

/** Fresh layer tools: L1 active, nothing locked or hidden. */
export function createLayerTools(): LayerTools {
  const active = signal(GAMEPLAY_LAYER);
  const locked = signal<ReadonlySet<number>>(new Set());
  const hidden = signal<ReadonlySet<number>>(new Set());
  return {
    active,
    locked,
    hidden,
    setActive(layer) {
      checkLayer(layer);
      active.value = layer;
    },
    toggleLocked(layer) {
      checkLayer(layer);
      locked.value = toggled(locked.value, layer);
    },
    toggleHidden(layer) {
      checkLayer(layer);
      hidden.value = toggled(hidden.value, layer);
    },
    place: (entry) => placeOnLayer(entry, active.value),
  };
}

/** The Entities on any of `layers` (Entities with a transform only). */
export function entitiesOnLayers(world: World, layers: ReadonlySet<number>): readonly Entity[] {
  if (layers.size === 0) return [];
  return world.entities.filter((entity) =>
    entity.transform !== undefined && layers.has(layerOfEntity(entity))
  );
}

/**
 * Sends the hidden and locked layers' Entities to the renderer (hidden ones are also not
 * pickable). Pass `active: false` when the layer tools are off (not a side-scroller, or a Test
 * Run): both sets are cleared.
 */
export function applyLayerVisibility(
  renderer: ContentRendererLike,
  world: World,
  tools: Pick<LayerTools, "locked" | "hidden">,
  active = true,
): void {
  const hidden = active ? entitiesOnLayers(world, tools.hidden.value) : [];
  const locked = active ? entitiesOnLayers(world, tools.locked.value) : [];
  renderer.setEditorHidden?.(hidden);
  renderer.setEditorLocked?.(locked);
}
