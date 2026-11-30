/**
 * Per-layer distance culling (REN-20).
 *
 * `render.cull` hides each mesh whose `mesh.layer` is out of range from the camera position
 * (`isLayerVisible`), and every Entity with the `hidden` Component. The editor and debug layers
 * show only while debug drawing is on (the debug overlay of a dev build). Frustum culling stays
 * with three.js. Visibility is the three.js `visible` flag, so lights and shadows treat culled
 * objects exactly like hidden ones. The Quality Preset's `drawDistanceScale` shortens the decor
 * distance (M03 §8.4) by scaling the measured distance.
 *
 * @module
 */

import { type EntityId, type Vec3, vec3 } from "@toyart/core";
import { isLayerVisible } from "../culling/layer_culling.ts";
import type { DrawnSlot } from "./render_sync_types.ts";

/** The empty editor-hidden set. */
const NO_IDS: ReadonlySet<EntityId> = new Set();

/**
 * Sets `visible` on every slot from its layer distance and the `hidden` Component.
 * `decorDistanceScale` multiplies `LAYER_CULL_DISTANCE.decor` (QualitySettings.drawDistanceScale).
 * Since M08: `showEditorLayer` draws the editor layer while a View Override is set (§8.1), and
 * Entities in `editorHidden` are not drawn (§15.3).
 */
export function cullByLayer(
  slots: readonly DrawnSlot[],
  cameraPosition: Readonly<Vec3>,
  showDebugLayers: boolean,
  decorDistanceScale = 1,
  showEditorLayer: boolean = showDebugLayers,
  editorHidden: ReadonlySet<EntityId> = NO_IDS,
): number {
  let visibleCount = 0;
  for (let index = 0; index < slots.length; index++) {
    const slot = slots[index];
    const distance = vec3.distance(slot.worldPosition, cameraPosition);
    const measured = slot.layer === "decor" ? distance / decorDistanceScale : distance;
    const visible = !slot.hidden && !(editorHidden.size > 0 && editorHidden.has(slot.id)) &&
      isLayerVisible(slot.layer, measured, showDebugLayers, showEditorLayer);
    slot.object.visible = visible;
    if (visible) visibleCount++;
  }
  return visibleCount;
}
