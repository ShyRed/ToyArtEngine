import { assertEquals, assertNotEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { BAKE_RECIPE_INFO, BAKE_RECIPE_VERSIONS, BAKE_RECIPES } from "./bake_recipes.ts";
import { bakeCacheKey, validateBakeSpec } from "./texture_bake_spec.ts";

function codeOf(run: () => unknown): string | undefined {
  const error = assertThrows(run);
  return isToyArtError(error) ? error.code : undefined;
}

Deno.test("the eight Bake Recipes are version 1 with defaults inside their ranges", () => {
  assertEquals(BAKE_RECIPES.length, 8);
  for (const recipe of BAKE_RECIPES) {
    assertEquals(BAKE_RECIPE_VERSIONS[recipe], 1);
    for (const range of Object.values(BAKE_RECIPE_INFO[recipe].params)) {
      assertEquals(range.min <= range.default && range.default <= range.max, true);
    }
  }
});

Deno.test("validateBakeSpec accepts a spec and returns it", () => {
  const spec = { recipe: "grain", seed: 7, params: { rings: 0.4 }, tileM: 0.5 };
  const validated: unknown = validateBakeSpec(spec);
  assertEquals(validated, spec);
});

Deno.test("validateBakeSpec rejects unknown recipes, keys, params and ranges with TAE7963", () => {
  assertEquals(codeOf(() => validateBakeSpec({ recipe: "plaid", seed: 1 })), "TAE7963");
  assertEquals(codeOf(() => validateBakeSpec({ recipe: "grain", seed: -1 })), "TAE7963");
  assertEquals(
    codeOf(() => validateBakeSpec({ recipe: "grain", seed: 1, params: { puff: 1 } })),
    "TAE7963",
  );
  assertEquals(
    codeOf(() => validateBakeSpec({ recipe: "grain", seed: 1, params: { rings: 3 } })),
    "TAE7963",
  );
  assertEquals(codeOf(() => validateBakeSpec({ recipe: "grain", seed: 1, size: 2 })), "TAE7963");
  assertEquals(codeOf(() => validateBakeSpec({ recipe: "grain", seed: 1, tileM: 0 })), "TAE7963");
  assertEquals(codeOf(() => validateBakeSpec(null)), "TAE7963");
});

Deno.test("bakeCacheKey fills defaults, so equal pixels share one key", () => {
  const plain = bakeCacheKey({ recipe: "lumps", seed: 3 }, 512, "webgpu");
  const explicit = bakeCacheKey(
    { recipe: "lumps", seed: 3, params: { cavities: 0.4, sizeM: 0.3 }, tileM: 2 },
    512,
    "webgpu",
  );
  assertEquals(plain, explicit);
  assertEquals(plain, "bake:lumps@1:3:cavities=0.4,sizeM=0.3:2m:512px:webgpu");
  assertNotEquals(plain, bakeCacheKey({ recipe: "lumps", seed: 3 }, 256, "webgpu"));
  assertNotEquals(plain, bakeCacheKey({ recipe: "lumps", seed: 3 }, 512, "webgl2"));
  assertNotEquals(plain, bakeCacheKey({ recipe: "lumps", seed: 4 }, 512, "webgpu"));
});
