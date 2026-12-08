/**
 * Factory seam of `renderer.impostors` (REN-39; M21 contract §13). Stream N replaces the inert
 * object below with the Impostor baker and batches; the backend only calls this factory and the
 * hooks of `visual_members.ts`.
 *
 * Inert behaviour: no species is baked and every count stays 0.
 *
 * @module
 */

import type { ImpostorStats } from "../../impostors/impostor_types.ts";
import type { BackendImpostors, VisualMemberContext } from "../visual_members.ts";

/** Creates the backend's Impostors (inert until stream N fills them). */
export function createBackendImpostors(_context: VisualMemberContext): BackendImpostors {
  const stats: ImpostorStats = { species: 0, instances: 0, atlasBytes: 0, bakedMs: 0 };
  return {
    stats,
    applyQuality() {},
    beforeDraw() {},
    dispose() {},
  };
}
