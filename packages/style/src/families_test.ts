import { assertEquals } from "@std/assert";
import { DETAIL_RECIPES, FAMILY_DETAIL_RECIPE, MATERIAL_FAMILIES } from "./families.ts";

Deno.test("13 Material Families with the two M03 families appended", () => {
  assertEquals(MATERIAL_FAMILIES.length, 13);
  assertEquals(MATERIAL_FAMILIES.slice(11), ["paintedMetal", "glassMarble"]);
  assertEquals(MATERIAL_FAMILIES[0], "vinyl");
});

Deno.test("every family has a detail recipe from DETAIL_RECIPES", () => {
  assertEquals(Object.keys(FAMILY_DETAIL_RECIPE).sort(), [...MATERIAL_FAMILIES].sort());
  for (const family of MATERIAL_FAMILIES) {
    assertEquals(DETAIL_RECIPES.includes(FAMILY_DETAIL_RECIPE[family]), true, family);
  }
  assertEquals(FAMILY_DETAIL_RECIPE.paintedMetal, "brush");
  assertEquals(FAMILY_DETAIL_RECIPE.gelWater, "none");
});
