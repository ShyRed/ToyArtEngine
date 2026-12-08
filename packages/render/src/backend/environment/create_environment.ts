/**
 * Factory seam of `renderer.environment` (REN-33; M21 contract §5). Stream L replaces the inert
 * object below with the environment map, PMREM and SH probe; the backend only calls this factory
 * and the hooks of `visual_members.ts`.
 *
 * Inert behaviour: `mapSize` follows `QualitySettings.environmentMapSize`, the probe stays zero,
 * nothing regenerates, and the toy material's environment term is neutral
 * (`materials/environment_term.ts`).
 *
 * @module
 */

import type { EnvironmentStats } from "../../environment.ts";
import { ENVIRONMENT_PROBE_FLOATS } from "../../environment.ts";
import type { BackendEnvironment, VisualMemberContext } from "../visual_members.ts";

/** Creates the backend's environment light (inert until stream L fills it). */
export function createBackendEnvironment(context: VisualMemberContext): BackendEnvironment {
  const stats: EnvironmentStats = { regenerations: 0, lastRegenerationMs: 0, version: 0 };
  let mapSize = context.settings().environmentMapSize;
  return {
    weight: 1,
    get mapSize() {
      return mapSize;
    },
    probe: new Float32Array(ENVIRONMENT_PROBE_FLOATS),
    stats,
    invalidate() {},
    applyQuality(settings) {
      mapSize = settings.environmentMapSize;
    },
    beforeDraw() {},
    dispose() {},
  };
}
