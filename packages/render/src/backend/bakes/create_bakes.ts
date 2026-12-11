/**
 * Factory of `renderer.bakes` (PROC-33; M21 contract §11.2): the {@link BakeRunner} with the GPU
 * pixel source, the World's session Generation Cache (`sessionGenerationCacheOf`: the engine
 * sets its engine version and turns it off for `game.generation.cache = false` and `?nocache=1`)
 * and the toy material binder ({@link MaterialBakes}), which it installs on the backend's toy materials.
 * On a software rasterizer the Quality's bake size is capped ({@link bakeSizeFor}).
 *
 * @module
 */

import type { World } from "@toyart/core";
import { sessionGenerationCacheOf } from "@toyart/procgen";
import type { BackendBakes, VisualMemberContext } from "../visual_members.ts";
import { familyBakeRecipes } from "../../materials/family_bakes.ts";
import { bakeSizeFor } from "./bake_budget.ts";
import { BakeRunner } from "./bake_runner.ts";
import { createGpuBakeSource } from "./gpu_bake_source.ts";
import { MaterialBakes } from "./material_bakes.ts";

/** Creates the backend's Texture Bakes. */
export function createBackendBakes(context: VisualMemberContext): BackendBakes {
  const runner = new BakeRunner({
    three: context.three,
    source: createGpuBakeSource(context.three, context.renderer),
    cache: Promise.resolve(sessionGenerationCacheOf(context.world)),
    backend: context.backend,
    quality: () => {
      const settings = context.settings();
      return {
        sizePx: bakeSizeFor(settings.textureBakeSize, context.adapter ?? "unknown"),
        budgetBytes: settings.textureBakeGpuBytes,
      };
    },
    levelName: () => currentLevelName(context.world),
    // Wall clock for `stats.totalMs` only (CPU timing, never a uniform: render_time_scan_test).
    now: () => performance.now(),
    budget: context.bakeBudget, // M23 §9.3: shared with the Impostor bakes
  });
  const binder = new MaterialBakes(context.three, runner);
  let styleVersion = -1;
  const syncStyle = () => {
    const style = readStyle(context.world);
    if (style === null || style.version === styleVersion) return;
    styleVersion = style.version;
    binder.applyStyle(familyBakeRecipes(style));
  };
  syncStyle();
  context.materials?.setBakeHooks(binder);
  return {
    get stats() {
      return runner.stats;
    },
    whenIdle: () => runner.whenIdle(),
    get draining() {
      return runner.draining;
    },
    workQueue: {
      name: "texture-bakes",
      pending: () => runner.pending,
      completed: () => runner.completed,
      whenIdle: () => runner.whenIdle(),
    },
    whenCached: () => runner.whenCached(),
    startDeferred() {
      runner.startDeferred();
    },
    applyQuality() {
      runner.applyQuality();
    },
    beforeDraw() {
      syncStyle();
      runner.frame();
    },
    dispose() {
      context.materials?.setBakeHooks(null);
      binder.dispose();
      runner.dispose();
    },
  };
}

/** The `style` Resource's version and preset, or null in a world without one. */
function readStyle(world: World) {
  try {
    return world.resource("style");
  } catch {
    return null;
  }
}

/** `level.currentId`, or "" when the world has no `level` Resource. */
function currentLevelName(world: World): string {
  try {
    const loose = world as unknown as { resource(name: string): unknown };
    const level = loose.resource("level") as { readonly currentId?: string | null } | undefined;
    return level?.currentId ?? "";
  } catch {
    return "";
  }
}
