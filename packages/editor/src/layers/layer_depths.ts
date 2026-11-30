/**
 * Side-scroller depth layers (EDT-25, M08 §15.3): the default placement depth of layers L0-L6,
 * which layer an Entity is on, and where a new Entity on a layer goes.
 *
 * Depths follow the side-scroller content rules: positive Z is towards the camera.
 *
 * @module
 */

import type { Entity, Vec3 } from "@toyart/core";
import type { EntityDocument } from "@toyart/world";

/** Placement depth (transform.position.z, m) of L0..L6 (TUNED). */
export const LAYER_DEPTHS: readonly number[] = Object.freeze([4, 0, -6, -25, -80, -150, -300]);

/** The gameplay layer (L1, z = 0): where the Player walks. */
export const GAMEPLAY_LAYER = 1;

/** Layers from this one back get a `parallaxLayer` Component on placement. */
export const FIRST_PARALLAX_LAYER = 2;

/** Highest layer the `parallaxLayer` Component accepts (its schema maximum). */
export const MAX_PARALLAX_COMPONENT_LAYER = 5;

/** The layer whose depth is closest to `z` (ties go to the nearer-to-camera layer). */
export function layerOfDepth(z: number): number {
  let best = 0;
  for (let layer = 1; layer < LAYER_DEPTHS.length; layer++) {
    if (Math.abs(LAYER_DEPTHS[layer] - z) < Math.abs(LAYER_DEPTHS[best] - z)) best = layer;
  }
  return best;
}

/** The layer an Entity is on: its `parallaxLayer.layer`, else the layer of its depth. */
export function layerOfEntity(entity: Entity): number {
  const byDepth = layerOfDepth(entity.transform?.position.z ?? 0);
  // `parallaxLayer` is a render Component; read structurally (the editor does not import render values).
  const parallax = (entity as { readonly parallaxLayer?: { readonly layer: number } }).parallaxLayer
    ?.layer;
  if (parallax === undefined) return byDepth;
  // L6 is stored as parallaxLayer 5: its depth tells them apart.
  return parallax === MAX_PARALLAX_COMPONENT_LAYER && byDepth > parallax ? byDepth : parallax;
}

/** A point moved onto a layer's depth. */
export function pointOnLayer(point: Vec3, layer: number): Vec3 {
  return { x: point.x, y: point.y, z: LAYER_DEPTHS[layer] ?? 0 };
}

/**
 * An entity entry placed on `layer`: `transform.position.z` set to the layer depth and, for L2 and
 * deeper, `parallaxLayer.layer` (L6 keeps the L5 look: the Component stops at 5).
 */
export function placeOnLayer(entry: EntityDocument, layer: number): EntityDocument {
  const record = entry as Record<string, unknown>;
  const transform = (record.transform ?? {}) as Record<string, unknown>;
  const position = (transform.position ?? {}) as Record<string, unknown>;
  const placed: Record<string, unknown> = {
    ...record,
    transform: { ...transform, position: { x: 0, y: 0, ...position, z: LAYER_DEPTHS[layer] ?? 0 } },
  };
  if (layer >= FIRST_PARALLAX_LAYER) {
    placed.parallaxLayer = { layer: Math.min(layer, MAX_PARALLAX_COMPONENT_LAYER) };
  } else {
    delete placed.parallaxLayer;
  }
  return placed as EntityDocument;
}
