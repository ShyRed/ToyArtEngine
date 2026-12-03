/**
 * The sea of an Open World (M13 §10.1): with `settings.openWorld.seaLevel` set, the Open World
 * spawns one runtime Entity `"sea"` with a camera-following `water` surface at that height, large
 * enough to cover the low-detail ring (`2 · (lowDetail + 1) · 64` m). No `uid`: never saved.
 *
 * Internal module.
 *
 * @module
 */

import type { SpawnData, World } from "@toyart/core";
import { CHUNK_SIZE_M } from "@toyart/world";
import type { OpenWorldRuntime } from "./open_world_runtime.ts";

/** The edge of the sea surface for the given low-detail radius, m. */
export function seaSizeFor(lowDetail: number): number {
  return 2 * (lowDetail + 1) * CHUNK_SIZE_M;
}

/** Spawns the sea once (when the Level has a sea level and the `water` Component exists). */
export function updateSea(world: World, runtime: OpenWorldRuntime): void {
  const seaLevel = runtime.setting?.seaLevel ?? null;
  if (seaLevel === null || runtime.sea !== null) return;
  if (!world.registry.components().some((component) => component.name === "water")) return;
  runtime.sea = world.spawn({
    name: { value: "sea" },
    transform: { position: { x: 0, y: seaLevel, z: 0 } },
    water: { followCamera: true, size: seaSizeFor(runtime.rings.lowDetail) },
  } as SpawnData);
}
