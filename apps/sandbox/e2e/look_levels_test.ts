/**
 * The Look Target Level list of the M21 QA tools (`look_levels.ts`, M21 contract §17.1): names and
 * Asset IDs follow the contract table, the visual manifest knows every name, and a Level file that
 * exists is registered in the sandbox under its name and Asset ID.
 *
 * @module
 */

import { assert, assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
import { VISUAL_LEVELS } from "../../../tools/visual/visual_manifest.ts";
import {
  availableLookLevels,
  levelAvailable,
  levelSourceFile,
  LOOK_LEVELS,
  missingLevelNote,
  requireLevel,
  TOY_FIGURE_CROWD,
} from "./look_levels.ts";

Deno.test("the four Look Target Levels follow the §17.1 table", () => {
  assertEquals(LOOK_LEVELS.map((level) => [level.name, level.assetId, level.rig]), [
    ["lookMeadow", "level.look-meadow", "side"],
    ["lookGlade", "level.look-glade", "follow"],
    ["lookVillage", "level.look-village", "threeQuarter"],
    ["lookDesert", "level.look-desert", "threeQuarter"],
  ]);
  for (const level of LOOK_LEVELS) {
    assertEquals(level.file, `apps/sandbox/content/levels/look-${level.slug}.level.json`);
    assert((VISUAL_LEVELS as readonly string[]).includes(level.name), level.name);
  }
  assert((VISUAL_LEVELS as readonly string[]).includes(TOY_FIGURE_CROWD.name));
});

Deno.test("Levels outside the list are always available; a missing one is explained", async () => {
  assertEquals(levelSourceFile("referenceDiorama"), null);
  assert(await levelAvailable("referenceDiorama"));
  const note = missingLevelNote("lookGlade", "grass bend");
  assertStringIncludes(note, "look-glade.level.json");
  assertStringIncludes(note, "grass bend skipped");
});

Deno.test("every listed Level exists, and a missing Level file fails instead of skipping", async () => {
  for (const level of LOOK_LEVELS) await requireLevel(level.name);
  await requireLevel(TOY_FIGURE_CROWD.name);
  await requireLevel("referenceDiorama");
  const error = await assertRejects(() =>
    requireLevel("lookGlade", "apps/sandbox/content/levels/look-renamed.level.json")
  );
  assertStringIncludes(String(error), "look-renamed.level.json does not exist");
});

Deno.test("every Look Target Level is registered under its name", async () => {
  // Read as text: importing the sandbox Levels here would need the app's Component augmentations.
  const registry = await Deno.readTextFile(
    new URL("../src/levels/levels_by_name.ts", import.meta.url),
  );
  assertEquals((await availableLookLevels()).length, LOOK_LEVELS.length);
  for (const level of LOOK_LEVELS) {
    assertStringIncludes(registry, `${level.name}: "${level.assetId}"`);
  }
  assertStringIncludes(registry, `${TOY_FIGURE_CROWD.name}:`);
});
