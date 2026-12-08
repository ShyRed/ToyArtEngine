/**
 * Factory seam of `renderer.grass` (REN-38; M21 contract §12). Stream N replaces the inert object
 * below with the Grass Field renderer; the backend only calls this factory and the hooks of
 * `visual_members.ts`.
 *
 * Inert behaviour: `grassField` Entities draw nothing and every count stays 0.
 *
 * @module
 */

import type { GrassStats } from "../../grass/grass_types.ts";
import type { BackendGrass, VisualMemberContext } from "../visual_members.ts";

/** Creates the backend's Grass Fields (inert until stream N fills them). */
export function createBackendGrass(_context: VisualMemberContext): BackendGrass {
  const stats: GrassStats = { blades: 0, cards: 0, tiles: 0, benders: 0 };
  return {
    stats,
    applyQuality() {},
    beforeDraw() {},
    dispose() {},
  };
}
