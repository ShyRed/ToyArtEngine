/**
 * What `renderer.environment`, `bakes`, `grass` and `impostors` answer before `start()` created the
 * backend (M21 contract §5, §11.2, §12, §13): inert members with zero counters. The environment's
 * `weight` set before start is handed to the backend's environment when it starts. Three-free and
 * tiny: it is part of the eager bundle with the Renderer facade.
 *
 * @module
 */

import { ENVIRONMENT_PROBE_FLOATS, type RenderEnvironment } from "./environment.ts";
import type { TextureBakes } from "./bakes.ts";
import type { RenderGrass } from "./grass/grass_types.ts";
import type { RenderImpostors } from "./impostors/impostor_types.ts";

/** An environment that is not drawing yet (weight 1, map size 0, zero probe). */
export function createDetachedEnvironment(): RenderEnvironment {
  return {
    weight: 1,
    mapSize: 0,
    probe: new Float32Array(ENVIRONMENT_PROBE_FLOATS),
    stats: Object.freeze({ regenerations: 0, lastRegenerationMs: 0, version: 0 }),
    invalidate() {},
  };
}

/** Texture Bakes before start: nothing resident, idle. */
export const DETACHED_BAKES: TextureBakes = Object.freeze({
  stats: Object.freeze({
    resident: 0,
    gpuBytes: 0,
    rendered: 0,
    cacheHits: 0,
    cacheMisses: 0,
    totalMs: 0,
  }),
  whenIdle: () => Promise.resolve(),
  whenCached: () => Promise.resolve(),
});

/** Grass before start: nothing drawn. */
export const DETACHED_GRASS: RenderGrass = Object.freeze({
  stats: Object.freeze({ blades: 0, cards: 0, tiles: 0, benders: 0 }),
});

/** Impostors before start: nothing baked. */
export const DETACHED_IMPOSTORS: RenderImpostors = Object.freeze({
  stats: Object.freeze({ species: 0, instances: 0, atlasBytes: 0, bakedMs: 0 }),
});
