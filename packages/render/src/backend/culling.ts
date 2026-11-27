/**
 * Per-layer distance culling (REN-20).
 *
 * `render.cull` hides each mesh whose `mesh.layer` is out of range from the camera position
 * (`isLayerVisible`), and every Entity with the `hidden` Component. The editor and debug layers
 * show only while debug drawing is on (the debug overlay of a dev build). Frustum culling stays
 * with three.js. Visibility is the three.js `visible` flag, so lights and shadows treat culled
 * objects exactly like hidden ones.
 *
 * @module
 */

import { type Vec3, vec3 } from "@toyart/core";
import { isLayerVisible } from "../culling/layer_culling.ts";
import type { MeshSlot } from "./render_sync.ts";

/** Sets `visible` on every slot from its layer distance and the `hidden` Component. */
export function cullByLayer(
  slots: readonly MeshSlot[],
  cameraPosition: Readonly<Vec3>,
  showDebugLayers: boolean,
): number {
  let visibleCount = 0;
  for (let index = 0; index < slots.length; index++) {
    const slot = slots[index];
    const visible = !slot.hidden &&
      isLayerVisible(
        slot.layer,
        vec3.distance(slot.worldPosition, cameraPosition),
        showDebugLayers,
      );
    slot.object.visible = visible;
    if (visible) visibleCount++;
  }
  return visibleCount;
}
