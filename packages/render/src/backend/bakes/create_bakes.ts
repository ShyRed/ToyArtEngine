/**
 * Factory of `renderer.bakes` (PROC-33; M21 contract §11.2): the {@link BakeRunner} with the GPU
 * pixel source, the Generation Cache (opened lazily; `?nocache=1` bypasses it) and the toy
 * material binder ({@link MaterialBakes}), which it installs on the backend's toy materials.
 *
 * @module
 */

import type { World } from "@toyart/core";
import {
  createNoopGenerationCache,
  type GenerationCache,
  openGenerationCache,
} from "@toyart/procgen";
import type { BackendBakes, VisualMemberContext } from "../visual_members.ts";
import { familyBakeRecipes } from "../../materials/family_bakes.ts";
import { BakeRunner } from "./bake_runner.ts";
import { createGpuBakeSource } from "./gpu_bake_source.ts";
import { MaterialBakes } from "./material_bakes.ts";

/** Creates the backend's Texture Bakes. */
export function createBackendBakes(context: VisualMemberContext): BackendBakes {
  const runner = new BakeRunner({
    three: context.three,
    source: createGpuBakeSource(context.three, context.renderer),
    cache: openBakeCache(),
    backend: context.backend,
    quality: () => {
      const settings = context.settings();
      return { sizePx: settings.textureBakeSize, budgetBytes: settings.textureBakeGpuBytes };
    },
    levelName: () => currentLevelName(context.world),
    // Wall clock for `stats.totalMs` only (CPU timing, never a uniform: render_time_scan_test).
    now: () => performance.now(),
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
    applyQuality() {
      runner.applyQuality();
    },
    beforeDraw: syncStyle,
    dispose() {
      context.materials?.setBakeHooks(null);
      binder.dispose();
      runner.dispose();
    },
  };
}

/** The Generation Cache, or a no-op one when the page asks for `?nocache=1`. */
function openBakeCache(): Promise<GenerationCache> {
  const search = (globalThis as { location?: { search?: string } }).location?.search ?? "";
  if (new URLSearchParams(search).get("nocache") === "1") {
    return Promise.resolve(createNoopGenerationCache());
  }
  return openGenerationCache();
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
