/**
 * Level format v4 (M12 §5.1): the v3 fixture (with `settings.recipe: null`) migrates with zero
 * dropped leaves and equals the committed v4 file byte for byte; a Level Recipe loads; every
 * format problem is a TAE7312 problem, all reported at once.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { formatDocument, loadDocument, migrateDocument } from "@toyart/assets";
import { checkNoDroppedLeaves, ToyArtError, type ValidationProblem } from "@toyart/core";
import { testdataUrl } from "../test_support.ts";
import type { LevelDocument } from "./level_document.ts";
import { levelFormat } from "./level_format.ts";
import { levelV3ToV4 } from "./level_v3_to_v4.ts";
import { levelV4ToV5 } from "./level_v4_to_v5.ts";

const v3 = JSON.parse(await Deno.readTextFile(testdataUrl("level-v3.level.json")));
const expectedText = await Deno.readTextFile(testdataUrl("level-v3-migrated.level.json"));

Deno.test("the v3 fixture migrates to the committed (now v5) file, dropping nothing", () => {
  assertEquals(v3.formatVersion, 3);
  const problems: ValidationProblem[] = [];
  checkNoDroppedLeaves(
    v3,
    levelV3ToV4.migrate(structuredClone(v3)),
    levelV3ToV4,
    "level 3 -> 4",
    problems,
  );
  assertEquals(problems, []);
  const result = migrateDocument(levelFormat, v3, { checkLeaves: true });
  assertEquals(result.fromVersion, 3);
  assertEquals(result.steps, [levelV3ToV4.doc, levelV4ToV5.doc]);
  const migrated = result.body as LevelDocument;
  assertEquals(migrated.settings?.recipe, null);
  assertEquals(formatDocument(migrated), expectedText);
});

Deno.test("the migration does not mutate its input", () => {
  const input = structuredClone(v3);
  const output = levelV3ToV4.migrate(input);
  assert(output !== input);
  assertEquals(input, v3);
});

Deno.test("a v4 Level Recipe loads", () => {
  const recipe = {
    name: "yard.sample",
    seed: 4294967295,
    overrides: { "terrain.amplitude": 3.5, "trees.recipe": "tree.round-oak", "rocks.on": true },
  };
  const document = { ...JSON.parse(expectedText), settings: { recipe } };
  const loaded = loadDocument(levelFormat, document, { registry: null });
  assertEquals(loaded.settings?.recipe, recipe);
});

Deno.test("an invalid Level Recipe reports every TAE7312 problem at once", () => {
  const recipe = {
    name: "Yard",
    seed: -1,
    overrides: { "bad key": 1, "terrain.text": "x".repeat(257), "terrain.nan": null },
    extra: 1,
  };
  const document = { ...JSON.parse(expectedText), settings: { recipe } };
  const error = assertThrows(
    () => loadDocument(levelFormat, document, { registry: null }),
    ToyArtError,
  );
  const problems = error.problems ?? [];
  const paths = problems.filter((p) => p.message.startsWith("TAE7312")).map((p) => p.path).sort();
  assertEquals(paths, [
    "settings.recipe.extra",
    "settings.recipe.name",
    "settings.recipe.overrides.bad key",
    "settings.recipe.overrides.terrain.nan",
    "settings.recipe.overrides.terrain.text",
    "settings.recipe.seed",
  ]);
});
