/**
 * Factory seam of `renderer.grass` (REN-38; M21 contract §12): the Grass Field renderer
 * (`grass_renderer.ts`) behind the backend's visual member hooks; tiles are planned around the
 * Frame's active camera.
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
    setWarmUp(warmUp) {
      renderer.setWarmUp(warmUp);
    },
    settleHeights() {
      renderer.settleHeights();
    },
    workQueue: {
      name: "grass-heights",
      pending: () => renderer.pendingHeightRows,
      completed: () => renderer.completedHeightRows,
      whenIdle: () => {
        renderer.settleHeights(); // drains: every row at once (M24 §3.4)
        return Promise.resolve();
      },
    },
    beforeDraw() {
      const camera = context.activeCamera();
      renderer.frame(camera.position, context.clock.nowS);
    },
    dispose() {
      renderer.dispose();
    },
  };
}
