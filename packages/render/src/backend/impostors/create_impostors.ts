/**
 * Factory seam of `renderer.impostors` (REN-39; M21 contract §13): the Impostor renderer
 * (`impostor_renderer.ts`) behind the backend's visual member hooks; cards fade by distance to
 * the Frame's active camera.
 *
 * @module
 */

import type { Any } from "../grass/grass_material.ts";
import type { BackendImpostors, VisualMemberContext } from "../visual_members.ts";
import { ImpostorRenderer } from "./impostor_renderer.ts";

/** Creates the backend's Impostors. */
export function createBackendImpostors(context: VisualMemberContext): BackendImpostors {
  const impostors = new ImpostorRenderer(
    context.three as Any,
    context.renderer,
    context.scene,
    context.world,
    context.settings(),
  );
  impostors.start();
  return {
    stats: impostors.stats,
    bakePending: () => impostors.bakePending(),
    applyQuality(settings) {
      impostors.applyQuality(settings);
    },
    beforeDraw() {
      const camera = context.activeCamera();
      impostors.frame(camera.position);
    },
    dispose() {
      impostors.dispose();
    },
  };
}
