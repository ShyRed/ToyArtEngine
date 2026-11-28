/**
 * The records of the style layer stack (M03 contract §4.3, §4.4, §4.8): Style Layers (pushed
 * layers, Style Zones, accessibility layers), the base transition, finished-fade records, and the
 * in-place ordering helpers that keep the layer list sorted by (priority, creation order) without
 * allocating per Tick.
 *
 * @module
 */

import type { StyleContribution } from "../vector/encode_override.ts";
import type { StyleBase } from "./style_base.ts";
import type { TickFade } from "./tick_fade.ts";

/** At most this many layers are evaluated per Tick (TAE4011 beyond). */
export const MAX_ACTIVE_LAYERS = 32;

/** What a layer is, as `style.layers()` reports it. */
export type LayerKind = "layer" | "zone" | "accessibility";

/** One Style Layer in the stack (pushed layer, Style Zone or accessibility layer). */
export interface LayerRecord {
  /** Creation order; also the `id` of its styleTransitionFinished events. */
  readonly uid: number;
  readonly id: string;
  readonly kind: LayerKind;
  priority: number;
  /** null: contributes nothing (a zone with an unknown style or a different projection). */
  contribution: StyleContribution | null;
  /** Element 0: the effective weight this Tick (a cell, see blend_vectors.ts). */
  readonly weight: Float64Array;
  fade: TickFade | null;
  fadeFrom: number;
  fadeTo: number;
  /** Event emitted when the fade finishes (null: none). */
  fadeEvent: "layerIn" | "layerOut" | null;
  released: boolean;
  /** Remove the layer when its fade finishes (release). */
  removeWhenFaded: boolean;
}

/** A running base transition (§4.4). */
export interface BaseTransition {
  readonly id: number;
  readonly from: StyleBase;
  readonly to: StyleBase;
  readonly fade: TickFade;
  /** Element 0: eased progress clamped to 0..1. */
  readonly progress: Float64Array;
  done: boolean;
}

/** A finished transition or fade, emitted as `styleTransitionFinished`. */
export interface StyleFinish {
  readonly id: number;
  readonly kind: "transition" | "layerIn" | "layerOut";
  readonly layer: string;
}

/** Inserts `record` at its (priority, uid) position (allocates: push time only). */
export function insertSorted(layers: LayerRecord[], record: LayerRecord): void {
  let at = layers.length;
  while (at > 0 && isAbove(layers[at - 1], record)) at--;
  layers.splice(at, 0, record);
}

/** Removes `record` by shifting the rest down (allocation-free). */
export function removeInPlace(layers: LayerRecord[], record: LayerRecord): void {
  const at = layers.indexOf(record);
  if (at < 0) return;
  for (let i = at; i < layers.length - 1; i++) layers[i] = layers[i + 1];
  layers.length--;
}

/** Moves `record` to its position after its priority changed (in place). */
export function resortInPlace(layers: LayerRecord[], record: LayerRecord): void {
  let at = layers.indexOf(record);
  while (at > 0 && isAbove(layers[at - 1], record)) {
    layers[at] = layers[at - 1];
    layers[--at] = record;
  }
  while (at < layers.length - 1 && isAbove(record, layers[at + 1])) {
    layers[at] = layers[at + 1];
    layers[++at] = record;
  }
}

/** True when `a` sorts above (after) `b`: higher priority, or same priority and created later. */
function isAbove(a: LayerRecord, b: LayerRecord): boolean {
  return a.priority > b.priority || (a.priority === b.priority && a.uid > b.uid);
}
