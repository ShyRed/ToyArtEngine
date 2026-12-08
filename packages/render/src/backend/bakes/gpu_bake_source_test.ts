/**
 * GPU bake draws (M21 contract §11.2, I2): bake quads draw with the renderer's lighting off, so
 * a Quality switch that turns shadows on or off never changes their render objects' cache keys
 * (a re-bake after the switch would otherwise rebuild every bake pipeline, TAE2013).
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import type { RenderTarget } from "../three_types.ts";
import { type BakeRenderer, drawUnlit } from "./gpu_bake_source.ts";

function fakeRenderer(): BakeRenderer & { target: unknown; lighting: { enabled: boolean } } {
  const gpu = {
    target: "screen" as unknown,
    lighting: { enabled: true },
    setRenderTarget(target: RenderTarget | null) {
      gpu.target = target;
    },
    getRenderTarget() {
      return gpu.target as RenderTarget | null;
    },
    readRenderTargetPixelsAsync: () => Promise.resolve(new Uint8Array(0)),
  };
  return gpu;
}

Deno.test("a bake quad draws into its target with lighting off, then both are restored", () => {
  const gpu = fakeRenderer();
  const target = { bake: true } as unknown as RenderTarget;
  const seen: unknown[] = [];
  drawUnlit(gpu, target, () => seen.push(gpu.target, gpu.lighting.enabled));
  assertEquals(seen, [target, false]);
  assertEquals(gpu.target, "screen");
  assertEquals(gpu.lighting.enabled, true);
});

Deno.test("a failing bake draw still restores the render target and lighting", () => {
  const gpu = fakeRenderer();
  assertThrows(() =>
    drawUnlit(gpu, {} as RenderTarget, () => {
      throw new Error("lost context");
    })
  );
  assertEquals(gpu.target, "screen");
  assertEquals(gpu.lighting.enabled, true);
});
