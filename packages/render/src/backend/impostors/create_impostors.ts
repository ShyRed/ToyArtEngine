/**
 * Factory seam of `renderer.impostors` (REN-39; M21 contract §13): the Impostor renderer
 * (`impostor_renderer.ts`) behind the backend's visual member hooks. Without a camera accessor
 * nothing is baked or drawn.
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
    applyQuality(settings) {
      impostors.applyQuality(settings);
    },
    beforeDraw() {
      const camera = context.camera?.() ?? null;
      impostors.frame(camera === null ? null : camera.position);
    },
    dispose() {
      impostors.dispose();
    },
  };
}
