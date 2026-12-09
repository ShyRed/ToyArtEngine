/**
 * The generation load report of a browser Game (M21 contract §18.1), loaded through `import()`
 * by the browser handle only when automation is on: the report is read through
 * `__toyart.generation.loadReport()`, which exists only in dev and automation builds, so plain
 * production builds never ship the recorder (§2.3).
 *
 * Internal module.
 *
 * @module
 */

import type { World } from "@toyart/core";
import { sessionGenerationCacheOf } from "@toyart/procgen";
import type { Renderer } from "@toyart/render";
import { toyFigureModelsOf } from "../figures/toy_figure_models.ts";
import { GenerationLoadRecorder } from "./load_report.ts";

/** A recorder reading a browser Game's Level, Generation Cache, renderer and Toy Figures. */
export function createGameLoadRecorder(
  world: World,
  renderer: Renderer,
  firstPlayableMs: () => number | null,
): GenerationLoadRecorder {
  return new GenerationLoadRecorder({
    now: () => performance.now(),
    level: () => {
      const level = world.resource("level");
      return level.current ?? level.currentId ?? "";
    },
    cache: () => {
      const cache = sessionGenerationCacheOf(world);
      return { enabled: cache.enabled, hits: cache.stats.hits, misses: cache.stats.misses };
    },
    bakesMs: () => renderer.bakes.stats.totalMs,
    impostorsMs: () => renderer.impostors.stats.bakedMs,
    figuresMs: () => toyFigureModelsOf(world).busyMs,
    firstPlayableMs,
  });
}
