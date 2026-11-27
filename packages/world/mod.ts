/**
 * @toyart/world: Scenes, levels, prefabs and open-world chunk streaming around a floating origin.
 *
 * Responsibilities:
 * - Levels and prefabs as JSON assets; (de)serialization of ECS component data.
 * - Chunk grid (default 64 m x 64 m, unbounded height); a chunk = procedural recipe + seed + edit
 *   layer.
 * - Streaming by distance rings: simulate, render, low-detail LOD, unloaded.
 * - Floating origin: recenter when the player is more than 1 km (default) from the origin and emit
 *   one shift event.
 * - Level-based games are a single chunk with no streaming (same code path).
 *
 * Status: stub. See README.md for what this package must not do.
 *
 * @module
 */

import type { PackageInfo } from "@toyart/core";

/** Placeholder describing this package until real features land. */
export const worldInfo: PackageInfo = {
  name: "@toyart/world",
  version: "0.0.0",
  dependsOn: ["@toyart/core", "@toyart/assets"],
};
