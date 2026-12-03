/**
 * `game.openWorld` (M13 §8.6). M13 seed: every Game gets the inactive facade (no Open World Room
 * yet): no Chunks, settled at once, zero stats; stream D replaces it with the live facade.
 *
 * @module
 */

import { type World } from "@toyart/core";
import { DEFAULT_STREAMING_RINGS } from "@toyart/world";
import type { GameOpenWorldFacade, OpenWorldStats } from "./open_world_types.ts";

/** Creates `game.openWorld` for `world` (the inactive facade until stream D lands). */
export function createOpenWorldFacade(world: World): GameOpenWorldFacade {
  void world;
  return {
    active: false,
    rings: DEFAULT_STREAMING_RINGS,
    bounds: null,
    center: Object.freeze({ x: 0, z: 0 }),
    focus: null,
    chunk: () => null,
    chunks: (out = []) => {
      out.length = 0;
      return out;
    },
    onChunk: () => () => {},
    teleport: () => {
      throw new Error("M13: not implemented");
    },
    whenSettled: () => Promise.resolve(),
    editKitPiece: () => Promise.reject(new Error("M13: not implemented")),
    editTerrain: () => Promise.reject(new Error("M13: not implemented")),
    stats: inactiveStats,
  };
}

/** The stats of a Game outside an Open World. */
function inactiveStats(): OpenWorldStats {
  return {
    origin: { x: 0, y: 0, z: 0 },
    recenters: 0,
    activation: { frames: 0, lastMs: 0, maxMs: 0, p95Ms: 0, overBudgetFrames: 0 },
    generation: { jobs: 0, lastMs: 0, maxMs: 0 },
    chunks: { unloaded: 0, lowDetail: 0, render: 0, simulate: 0 },
    outstandingRequests: 0,
    stalls: 0,
    holding: false,
    assets: { loaded: 0, failed: 0, total: 0, bytesLoaded: 0, bytesTotal: 0 },
  };
}
