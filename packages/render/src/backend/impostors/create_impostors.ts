/**
 * Factory seam of `renderer.impostors` (REN-39; M21 contract §13): the Impostor renderer
 * (`impostor_renderer.ts`) behind the backend's visual member hooks, with the World's session
 * Generation Cache (`sessionGenerationCacheOf`, shared with the Texture Bakes) for its atlases
 * (`impostor` namespace); cards fade by distance to the Frame's active camera.
 *
 * @module
 */

import { sessionGenerationCacheOf } from "@toyart/procgen";
import type { Any } from "../grass/grass_material.ts";
import type { BackendImpostors, VisualMemberContext } from "../visual_members.ts";
import { ImpostorAtlasStore } from "./impostor_cache.ts";
import { ImpostorRenderer } from "./impostor_renderer.ts";

/** Creates the backend's Impostors. */
export function createBackendImpostors(context: VisualMemberContext): BackendImpostors {
  const impostors = new ImpostorRenderer(
    context.three as Any,
    context.renderer,
    context.scene,
    context.world,
    {
      settings: context.settings(),
      backend: context.backend,
      store: new ImpostorAtlasStore(Promise.resolve(sessionGenerationCacheOf(context.world))),
      editorHidden: (entity) => context.parts.generated.isEditorHidden(entity),
      owners: context.parts.generated.drawables.owners,
    },
  );
  impostors.start();
  return {
    stats: impostors.stats,
    loadCached: () => impostors.loadCached(),
    bakePending: () => impostors.bakePending(),
    settle: () => impostors.settle(),
    workQueue: {
      name: "impostor-bakes",
      pending: () => impostors.pending,
      completed: () => impostors.completed,
      // Drains: every drawn species bakes now, inside the recompile-guard exemption like the
      // Level warm-up's bakes (M24 §3.4).
      whenIdle: async () => {
        context.parts.counters.beginQualitySwitch();
        try {
          await impostors.whenIdle();
        } finally {
          context.parts.counters.endQualitySwitch();
        }
      },
    },
    setWarmUp(warmUp) {
      impostors.warmUp = warmUp;
    },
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
