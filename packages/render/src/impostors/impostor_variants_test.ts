import { assert, assertEquals, assertNotEquals } from "@std/assert";
import { IMPOSTOR_VARIANTS_DEFAULT, impostorVariantSeed } from "./impostor_variants.ts";

Deno.test("impostorVariantSeed: seeds congruent modulo the variant count share one seed", () => {
  assertEquals(impostorVariantSeed("oak", 7, 6), impostorVariantSeed("oak", 13, 6));
  assertEquals(impostorVariantSeed("oak", 0, 6), impostorVariantSeed("oak", 600, 6));
  assertEquals(impostorVariantSeed("oak", -1, 6), impostorVariantSeed("oak", 5, 6));
});

Deno.test("impostorVariantSeed: a Recipe has exactly `variants` distinct seeds", () => {
  const seeds = new Set<number>();
  for (let seed = 0; seed < 1000; seed++) seeds.add(impostorVariantSeed("pine", seed * 7919, 6));
  assertEquals(seeds.size, 6);
  const one = new Set<number>();
  for (let seed = 0; seed < 50; seed++) one.add(impostorVariantSeed("pine", seed, 1));
  assertEquals(one.size, 1);
});

Deno.test("impostorVariantSeed: non-negative int32, deterministic and Recipe-dependent", () => {
  for (const seed of [0, 1, 2 ** 31, 2 ** 32 - 1, -123456, 98765.7]) {
    const value = impostorVariantSeed("birch", seed, 16);
    assert(Number.isInteger(value) && value >= 0 && value <= 0x7fffffff, `${seed} -> ${value}`);
    assertEquals(impostorVariantSeed("birch", seed, 16), value);
  }
  assertNotEquals(impostorVariantSeed("birch", 3, 6), impostorVariantSeed("willow", 3, 6));
  assertNotEquals(impostorVariantSeed("birch", 3, 6), impostorVariantSeed("birch", 4, 6));
});

Deno.test("impostorVariantSeed: pinned values (changing them changes every Impostor atlas)", () => {
  assertEquals(IMPOSTOR_VARIANTS_DEFAULT, 6);
  assertEquals(impostorVariantSeed("oak", 0, 6), 1368994249);
  assertEquals(impostorVariantSeed("oak", 1, 6), 1959946036);
  assertEquals(impostorVariantSeed("pine", 5, 6), 5732312);
});

Deno.test("impostorVariantSeed: a variant count below 1 counts as 1", () => {
  assertEquals(impostorVariantSeed("oak", 5, 0), impostorVariantSeed("oak", 9, 1));
});
