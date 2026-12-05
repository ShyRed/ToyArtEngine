import { assertEquals } from "@std/assert";
import { deriveSeed } from "@toyart/core";
import { sfxVariantSeed } from "./sfx_seeds.ts";

Deno.test("variant seeds derive from the preset name and index", () => {
  assertEquals(sfxVariantSeed("boing", 2), deriveSeed(0, "sfx", "boing", 2));
  const seeds = new Set([0, 1, 2, 3].map((i) => sfxVariantSeed("boing", i)));
  seeds.add(sfxVariantSeed("pop", 0));
  assertEquals(seeds.size, 5);
});
