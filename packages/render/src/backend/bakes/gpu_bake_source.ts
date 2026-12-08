/**
 * Renders Texture Bake pixels on the GPU (M21 §11.2): the recipe's quad (`bake_graph.ts`) into an
 * RGBA8 target of the bake's size, read back with `readRenderTargetPixelsAsync` (both backends).
 * One target per size is kept while bakes of that size render; `warm` renders every recipe once
 * into a small target, so all eight pipelines compile with the first bake of a Level.
 *
 * @module
 */

import type { BakeRecipeId, TextureBakeSpec } from "@toyart/procgen";
import { BAKE_RECIPES } from "@toyart/procgen";
import type { RenderTarget, ThreeModule, WebGPURenderer } from "../three_types.ts";
import { type BakeQuad, createBakeQuad } from "./bake_graph.ts";
import type { BakeUniformValues } from "./bake_params.ts";
import { createBakeTarget, packedPixels } from "./bake_textures.ts";

/** Where the bake runner gets pixels from (the GPU, or a fake in tests). */
export interface BakePixelSource {
  /** RGBA8 pixels (`sizePx`² × 4, row 0 first) of one bake. Rejects when it cannot render. */
  render(spec: TextureBakeSpec, values: BakeUniformValues, sizePx: number): Promise<Uint8Array>;
  /** Compiles every recipe's pipeline (once; later calls do nothing). */
  warm(): void;
  dispose(): void;
}

/** Size of the warm-up target. */
const WARM_SIZE_PX = 64;

/** The renderer members a GPU bake needs. */
interface BakeRenderer {
  setRenderTarget(target: RenderTarget | null): void;
  getRenderTarget?(): RenderTarget | null;
  readRenderTargetPixelsAsync(
    target: RenderTarget,
    x: number,
    y: number,
    width: number,
    height: number,
  ): Promise<ArrayBufferView>;
}

/** The GPU source, or null when the module or renderer cannot draw and read back (stand-ins). */
export function createGpuBakeSource(
  three: ThreeModule,
  renderer: WebGPURenderer,
): BakePixelSource | null {
  const gpu = renderer as unknown as BakeRenderer;
  if (typeof gpu.readRenderTargetPixelsAsync !== "function") return null;
  const probe = createBakeQuad(three, "speckle");
  if (probe === null) return null;
  const quads = new Map<BakeRecipeId, BakeQuad>([["speckle", probe]]);
  const targets = new Map<number, RenderTarget>();
  let warmed = false;

  const quadOf = (recipe: BakeRecipeId): BakeQuad => {
    let quad = quads.get(recipe);
    if (quad === undefined) {
      quad = createBakeQuad(three, recipe)!;
      quads.set(recipe, quad);
    }
    return quad;
  };
  const targetOf = (sizePx: number): RenderTarget => {
    let target = targets.get(sizePx);
    if (target === undefined) {
      target = createBakeTarget(three, sizePx);
      targets.set(sizePx, target);
    }
    return target;
  };
  const draw = (quad: BakeQuad, target: RenderTarget) => {
    const previous = gpu.getRenderTarget?.() ?? null;
    gpu.setRenderTarget(target);
    try {
      quad.quad.render(renderer);
    } finally {
      gpu.setRenderTarget(previous);
    }
  };

  return {
    async render(spec, values, sizePx) {
      const quad = quadOf(spec.recipe);
      const target = targetOf(sizePx);
      quad.set(values, sizePx);
      draw(quad, target);
      const data = await gpu.readRenderTargetPixelsAsync(target, 0, 0, sizePx, sizePx);
      const pixels = packedPixels(data, sizePx);
      if (pixels === null) throw new Error(`readback returned ${data.byteLength} bytes`);
      return pixels;
    },
    warm() {
      if (warmed) return;
      warmed = true;
      const target = targetOf(WARM_SIZE_PX);
      for (const recipe of BAKE_RECIPES) draw(quadOf(recipe), target);
    },
    dispose() {
      for (const quad of quads.values()) quad.material.dispose();
      for (const target of targets.values()) target.dispose();
      quads.clear();
      targets.clear();
    },
  };
}
