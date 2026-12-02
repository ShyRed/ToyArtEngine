/**
 * `checkLevelRecipeSetting` and `assertLevelRecipeSetting` (M12 §5.1, TAE7312).
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, type ValidationProblem } from "@toyart/core";
import {
  assertLevelRecipeSetting,
  checkLevelRecipeSetting,
  MAX_LEVEL_RECIPE_OVERRIDES,
} from "./level_recipe_setting.ts";

function problemsOf(value: unknown): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  checkLevelRecipeSetting(value, "settings.recipe", problems);
  return problems;
}

Deno.test("null and a valid setting have no problems", () => {
  assertEquals(problemsOf(null), []);
  assertEquals(problemsOf({ name: "yard.sample", seed: 0, overrides: {} }), []);
  assertEquals(
    problemsOf({ name: "dungeon.big-one", seed: 7, overrides: { "layout.rooms": 6 } }),
    [],
  );
});

Deno.test("a non-object, missing fields and too many overrides are TAE7312", () => {
  assertEquals(problemsOf("yard.sample").length, 1);
  assertEquals(problemsOf({}).map((p) => p.path), [
    "settings.recipe.name",
    "settings.recipe.seed",
    "settings.recipe.overrides",
  ]);
  const overrides: Record<string, number> = {};
  for (let i = 0; i <= MAX_LEVEL_RECIPE_OVERRIDES; i++) overrides[`step.p${i}`] = i;
  const problems = problemsOf({ name: "a.b", seed: 1.5, overrides });
  assertEquals(problems.map((p) => p.path), ["settings.recipe.seed", "settings.recipe.overrides"]);
  for (const problem of problems) assertEquals(problem.message.startsWith("TAE7312: "), true);
});

Deno.test("assertLevelRecipeSetting throws TAE7312 with every problem", () => {
  const error = assertThrows(() =>
    assertLevelRecipeSetting("yard", { name: "x", seed: 1, overrides: { "a.b": Infinity } })
  );
  assertEquals(isToyArtError(error, "TAE7312"), true);
  const setting = assertLevelRecipeSetting("yard", { name: "a.b", seed: 1, overrides: {} });
  assertEquals(setting?.name, "a.b");
  assertEquals(assertLevelRecipeSetting("yard", null), null);
});
