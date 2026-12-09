/**
 * Style imports only core, so `STYLE_BAKE_RECIPES` (the recipes a Material Family may bake, Style
 * v3) repeats procgen's `BAKE_RECIPES` (M21 §11.1). Render sees both packages and keeps them equal.
 */

import { assertEquals } from "@std/assert";
import { BAKE_RECIPES } from "@toyart/procgen";
import { STYLE_BAKE_RECIPES } from "@toyart/style";

Deno.test("the Style v3 bake recipes equal procgen's BAKE_RECIPES", () => {
  assertEquals([...STYLE_BAKE_RECIPES], [...BAKE_RECIPES]);
});
