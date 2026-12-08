/**
 * Factory seam of `renderer.bakes` (PROC-33; M21 contract §11.2). Stream S replaces the inert
 * object below with the bake runner; the backend only calls this factory and the hooks of
 * `visual_members.ts`.
 *
 * Inert behaviour: no bake is ever requested, `whenIdle` resolves at once and every material
 * samples the neutral bake (`materials/bake_term.ts`).
 *
 * @module
 */

import type { TextureBakeStats } from "../../bakes.ts";
import type { BackendBakes, VisualMemberContext } from "../visual_members.ts";

/** Creates the backend's Texture Bakes (inert until stream S fills them). */
export function createBackendBakes(_context: VisualMemberContext): BackendBakes {
  const stats: TextureBakeStats = {
    resident: 0,
    gpuBytes: 0,
    rendered: 0,
    cacheHits: 0,
    cacheMisses: 0,
    totalMs: 0,
  };
  return {
    stats,
    whenIdle: () => Promise.resolve(),
    applyQuality() {},
    beforeDraw() {},
    dispose() {},
  };
}
