/**
 * The Generation section's rows (M12 §14): critical rows from the catalog (json hidden, sliders
 * with bounds, effective values), read-only rows without the catalog, cosmetic rows from the
 * Generator registry, and the Recipe select's step Recipes.
 */

import { assert, assertEquals } from "@std/assert";
import { createGeneratorRegistry, createRecipeLibrary } from "@toyart/procgen";
import { SHIPPED_GENERATORS, SHIPPED_RECIPES } from "@toyart/procgen/generators";
import { parseCriticalCatalog } from "./critical_catalog.ts";
import { generationGroups, overrideSide, stepRecipeNames } from "./generation_rows.ts";
import { CATALOG_FIXTURE, YARD_RECIPE } from "./testdata/generation_fixtures.ts";

const generators = createGeneratorRegistry(SHIPPED_GENERATORS);
const library = createRecipeLibrary([...SHIPPED_RECIPES, YARD_RECIPE]);
const catalog = parseCriticalCatalog(CATALOG_FIXTURE);
const setting = {
  name: "yard.test",
  seed: 7,
  overrides: { "ground.amplitude": 9, "grass.density": 0.5 },
};

Deno.test("critical rows come from the catalog: json params hidden, effective values shown", () => {
  const [ground] = generationGroups({ library, generators, catalog, setting });
  assertEquals(ground.side, "critical");
  assertEquals(ground.note, undefined);
  assertEquals(ground.rows.map((row) => row.param), [
    "amplitude",
    "octaves",
    "islands",
    "material",
    "label",
    "baseHeight",
  ]);
  const row = (param: string) => ground.rows.find((candidate) => candidate.param === param)!;
  // Override, else the step's param, else the catalog default (JSON text parsed).
  assertEquals([row("amplitude").value, row("amplitude").overridden], [9, true]);
  assertEquals([row("octaves").value, row("octaves").overridden], [5, false]);
  assertEquals(row("islands").value, false);
  assertEquals(row("material").value, "felt");
  assertEquals(row("amplitude").key, "ground.amplitude");
  assertEquals(
    [row("amplitude").control, row("amplitude").min, row("amplitude").max, row("amplitude").unit],
    ["slider", 0, 20, "m"],
  );
  assertEquals([row("octaves").control, row("octaves").integer], ["slider", true]);
  assertEquals(row("islands").control, "checkbox");
  assertEquals([row("material").control, row("material").values], [
    "select",
    ["felt", "cork", "wood"],
  ]);
  assertEquals(row("label").control, "text");
  assertEquals(row("baseHeight").control, "number"); // no bounds: no slider
  assert(ground.rows.every((candidate) => !candidate.readOnly));
});

Deno.test("without the catalog critical rows are read-only, from step params and overrides", () => {
  const [ground] = generationGroups({ library, generators, catalog: null, setting });
  assert(ground.note?.includes("unavailable"));
  assertEquals(ground.rows.map((row) => [row.param, row.value, row.readOnly]), [
    ["amplitude", 9, true],
    ["octaves", 5, true],
  ]);
});

Deno.test("a critical Generator missing from the catalog is named in the group note", () => {
  const empty = parseCriticalCatalog({ generators: [] });
  const [ground] = generationGroups({ library, generators, catalog: empty, setting });
  assert(ground.note?.includes(`"terrain"`));
  assert(ground.rows.every((row) => row.readOnly));
});

Deno.test("cosmetic rows come from the Generator registry schema", () => {
  const [, grass] = generationGroups({ library, generators, catalog, setting });
  assertEquals(grass.side, "cosmetic");
  const density = grass.rows.find((row) => row.param === "density")!;
  assertEquals([density.key, density.value, density.overridden], ["grass.density", 0.5, true]);
  const maxPoints = grass.rows.find((row) => row.param === "maxPoints")!;
  assertEquals([maxPoints.value, maxPoints.integer, maxPoints.control], [5000, true, "slider"]);
});

Deno.test("the Recipe select lists step Recipes only; override sides follow the steps", () => {
  const names = stepRecipeNames(library);
  assert(names.includes("yard.test"));
  assert(!names.includes("tree.round-oak")); // a single-Generator Recipe
  assertEquals(overrideSide(library, "yard.test", "ground.amplitude"), "critical");
  assertEquals(overrideSide(library, "yard.test", "grass.density"), "cosmetic");
  assertEquals(overrideSide(library, "yard.test", "nope.x"), undefined);
  assertEquals(
    generationGroups({ library, generators, catalog, setting: { ...setting, name: "x.y" } }),
    [],
  );
});
