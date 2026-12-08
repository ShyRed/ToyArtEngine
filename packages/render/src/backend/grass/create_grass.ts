/**
 * Factory seam of `renderer.grass` (REN-38; M21 contract §12): the Grass Field renderer
 * (`grass_renderer.ts`) behind the backend's visual member hooks. Without a camera accessor (a
 * backend that does not pass one) fields are tracked but nothing is drawn.
 *
 * @module
 */

import type { BackendGrass, VisualMemberContext } from "../visual_members.ts";
import type { Any } from "./grass_material.ts";
import { GrassRenderer } from "./grass_renderer.ts";

/** Creates the backend's Grass Fields. */
export function createBackendGrass(context: VisualMemberContext): BackendGrass {
  const renderer = new GrassRenderer(
    context.three as Any,
    context.scene,
    context.world,
    context.settings(),
    context.cameraPhysics,
  );
  renderer.start();
  return {
    stats: renderer.stats,
    applyQuality(settings) {
      renderer.applyQuality(settings);
    },
    beforeDraw() {
      const camera = context.camera?.() ?? null;
      renderer.frame(camera === null ? null : camera.position, context.clock.nowS);
    },
    dispose() {
      renderer.dispose();
    },
  };
}
