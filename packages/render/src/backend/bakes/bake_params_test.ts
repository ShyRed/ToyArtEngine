import { assert, assertEquals } from "@std/assert";
import { BAKE_RECIPE_INFO, BAKE_RECIPES, bakeCacheKey } from "@toyart/procgen";
import {
  bakeSizeFor,
  fitBakeBudget,
  MIN_BAKE_SIZE_PX,
  SOFTWARE_BAKE_MAX_PX,
} from "./bake_budget.ts";
import { bakeUniformValues, CELLS_PER_M } from "./bake_params.ts";
import { bakeSpecKey } from "./bake_spec_key.ts";
import { bakeGpuBytes, packedPixels } from "./bake_textures.ts";

Deno.test("bakeGpuBytes counts mip 0 and its chain (4/3)", () => {
  assertEquals(bakeGpuBytes(256), Math.ceil((256 * 256 * 4 * 4) / 3));
  assertEquals(bakeGpuBytes(1), 6);
});

Deno.test("bakeSizeFor caps bakes on a software rasterizer only", () => {
  assertEquals(bakeSizeFor(1024, "swiftshader"), SOFTWARE_BAKE_MAX_PX);
  assertEquals(bakeSizeFor(256, "swiftshader"), SOFTWARE_BAKE_MAX_PX, "low is capped too");
  assertEquals(bakeSizeFor(64, "swiftshader"), 64, "a smaller size stays");
  assertEquals(bakeSizeFor(1024, "gpu"), 1024);
  assertEquals(bakeSizeFor(512, "unknown"), 512);
});

Deno.test("fitBakeBudget leaves bakes alone under the cap", () => {
  const fit = fitBakeBudget([512, 512], bakeGpuBytes(512) * 2);
  assertEquals(fit.sizes, [512, 512]);
  assertEquals(fit.halved, false);
  assertEquals(fit.fittedBytes, fit.requestedBytes);
});

Deno.test("fitBakeBudget halves the largest first and never below the minimum", () => {
  const fit = fitBakeBudget([1024, 512, 256], bakeGpuBytes(512) * 2 + bakeGpuBytes(256));
  assertEquals(fit.sizes, [512, 512, 256]);
  assert(fit.halved);
  const floor = fitBakeBudget([128, 128], 1);
  assertEquals(floor.sizes, [MIN_BAKE_SIZE_PX, MIN_BAKE_SIZE_PX]);
  assert(floor.fittedBytes > 1, "every bake stays, even over the cap");
});

Deno.test("bake uniforms: integer cells per tile, defaults filled, seed folded", () => {
  for (const recipe of BAKE_RECIPES) {
    const values = bakeUniformValues({ recipe, seed: 0xffffffff });
    assert(Number.isInteger(values.features) && values.features >= 1, recipe);
    assert(values.seed < 65521, recipe);
    assertEquals(values.tileM, BAKE_RECIPE_INFO[recipe].tileM, recipe);
  }
  const grain = bakeUniformValues({ recipe: "grain", seed: 1, tileM: 2 });
  assertEquals(grain.features, 2 * CELLS_PER_M.grain!);
});

Deno.test("bakeSpecKey drops size and backend; equal pixels give equal keys", () => {
  const spec = { recipe: "lumps", seed: 7 } as const;
  assertEquals(`${bakeSpecKey(spec)}:1px:webgpu`, bakeCacheKey(spec, 1, "webgpu"));
  assertEquals(bakeSpecKey(spec), bakeSpecKey({ ...spec, params: {} }));
  assert(bakeSpecKey(spec) !== bakeSpecKey({ ...spec, seed: 8 }));
});

Deno.test("packedPixels repacks padded readback rows", () => {
  const size = 2;
  const padded = new Uint8Array(2 * 16);
  padded.set([1, 2, 3, 4, 5, 6, 7, 8], 0);
  padded.set([9, 10, 11, 12, 13, 14, 15, 16], 16);
  assertEquals(
    packedPixels(padded, size),
    Uint8Array.from({ length: 16 }, (_, i) => i + 1),
  );
  assertEquals(packedPixels(new Uint8Array(4), size), null);
});
