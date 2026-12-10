/**
 * Factory of `renderer.environment` (REN-33, REN-34; M21 contract §5, §6): the environment light
 * (`environment_light.ts`: map, PMREM and SH probe) and, driven from the same hook, the light
 * shafts (`../shafts/light_shafts.ts`: god-ray uniforms, Shaft Cards, motes), since both follow
 * the Frame's resolved sky. The backend only calls this factory and the hooks of
 * `visual_members.ts`.
 *
 * @module
 */

import { LightShafts } from "../shafts/light_shafts.ts";
import type { BackendEnvironment, VisualMemberContext } from "../visual_members.ts";
import { EnvironmentLight } from "./environment_light.ts";

/** Creates the backend's environment light and light shafts. */
export function createBackendEnvironment(context: VisualMemberContext): BackendEnvironment {
  const parts = context.parts;
  const light = new EnvironmentLight({
    three: context.three,
    renderer: context.renderer,
    clock: context.clock,
    sky: parts.sky.uniforms,
    skyParams: parts.frameStyle.sky,
    // The sky of this Frame, also in held and Level warm-up Frames (M24 §4.3 note (CI)).
    refreshSky: () => parts.frameStyle.applySky(parts.cameraRig.yawDeg),
  }, context.settings());
  const shafts = new LightShafts({
    three: context.three,
    world: context.world,
    scene: context.scene,
    postUniforms: parts.postUniforms,
    particles: parts.particles,
  });
  shafts.applyQuality(context.settings());
  return {
    get weight() {
      return light.weight;
    },
    set weight(value: number) {
      light.weight = value;
    },
    get mapSize() {
      return light.mapSize;
    },
    probe: light.probe,
    stats: light.stats,
    invalidate() {
      light.invalidate();
    },
    applyQuality(settings) {
      light.applyQuality(settings);
      shafts.applyQuality(settings);
    },
    beforeDraw() {
      const vector = parts.styleUniforms.frameVector;
      light.beforeDraw(vector);
      shafts.beforeDraw(vector, parts.frameStyle.sky.sunDirection, context.activeCamera());
    },
    planView() {
      const vector = parts.styleUniforms.frameVector;
      light.applyView(vector);
      shafts.beforeDraw(vector, parts.frameStyle.sky.sunDirection, context.activeCamera());
    },
    dispose() {
      shafts.dispose();
      light.dispose();
    },
  };
}
