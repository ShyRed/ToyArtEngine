/**
 * Level format v5 (M13 §4): the v4 fixture migrates with zero dropped leaves and equals the
 * committed v5 file byte for byte; an Open World setting loads and reads with defaults; every
 * format problem is a TAE7503 problem, all reported at once.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { formatDocument, loadDocument, migrateDocument } from "@toyart/assets";
import { checkNoDroppedLeaves, ToyArtError, type ValidationProblem } from "@toyart/core";
import { testdataUrl } from "../test_support.ts";
import type { LevelDocument } from "./level_document.ts";
import { levelFormat } from "./level_format.ts";
import { levelV4ToV5 } from "./level_v4_to_v5.ts";
import { DEFAULT_STREAMING_RINGS, readOpenWorldSetting } from "./open_world_setting.ts";

const v4 = JSON.parse(await Deno.readTextFile(testdataUrl("level-v4.level.json")));
const expectedText = await Deno.readTextFile(testdataUrl("level-v4-migrated.level.json"));

Deno.test("the v4 fixture migrates to the committed v5 file, dropping nothing", () => {
  assertEquals(v4.formatVersion, 4);
  const problems: ValidationProblem[] = [];
  checkNoDroppedLeaves(
    v4,
    levelV4ToV5.migrate(structuredClone(v4)),
    levelV4ToV5,
    "level 4 -> 5",
    problems,
  );
  assertEquals(problems, []);
  const result = migrateDocument(levelFormat, v4, { checkLeaves: true });
  assertEquals(result.fromVersion, 4);
  assertEquals(result.steps, [levelV4ToV5.doc]);
  const migrated = result.body as LevelDocument;
  assertEquals(migrated.settings?.openWorld, undefined);
  assertEquals(readOpenWorldSetting(migrated), null);
  assertEquals(formatDocument(migrated), expectedText);
});

Deno.test("the migration does not mutate its input", () => {
  const input = structuredClone(v4);
  const output = levelV4ToV5.migrate(input);
  assert(output !== input);
  assertEquals(input, v4);
});

Deno.test("an Open World setting loads and reads with its defaults", () => {
  const base = JSON.parse(expectedText);
  const document = { ...base, settings: { ...base.settings, openWorld: { seaLevel: 0 } } };
  const loaded = loadDocument(levelFormat, document, { registry: null });
  const setting = readOpenWorldSetting(loaded);
  assertEquals(setting, { rings: DEFAULT_STREAMING_RINGS, bounds: null, seaLevel: 0 });
});

Deno.test("rings and bounds read as written", () => {
  const base = JSON.parse(expectedText);
  const openWorld = {
    rings: { simulate: 0, render: 2, lowDetail: 4 },
    bounds: { minX: -2, minZ: -2, maxX: 2, maxZ: 2 },
  };
  const document = { ...base, settings: { ...base.settings, openWorld } };
  const setting = readOpenWorldSetting(loadDocument(levelFormat, document, { registry: null }));
  assertEquals(setting, { ...openWorld, seaLevel: null });
});

Deno.test("an invalid Open World setting reports every TAE7503 problem at once", () => {
  const base = JSON.parse(expectedText);
  const openWorld = {
    rings: { simulate: 4, render: 2, lowDetail: 17 },
    bounds: { minX: 3, minZ: 3, maxX: 5, maxZ: 5 },
    seaLevel: "low",
    extra: 1,
  };
  const document = {
    ...base,
    settings: { ...base.settings, recipe: null, openWorld },
  };
  const error = assertThrows(
    () => loadDocument(levelFormat, document, { registry: null }),
    ToyArtError,
  );
  const problems = error.problems ?? [];
  const paths = problems.filter((p) => p.message.startsWith("TAE7503")).map((p) => p.path).sort();
  assertEquals(paths, [
    "chunk",
    "settings.openWorld.extra",
    "settings.openWorld.rings.lowDetail",
    "settings.openWorld.seaLevel",
    "settings.recipe",
  ]);
});

Deno.test("readOpenWorldSetting throws TAE7503 for rings out of order", () => {
  const base = JSON.parse(expectedText) as LevelDocument;
  const level = {
    ...base,
    settings: { ...base.settings, openWorld: { rings: { simulate: 3, render: 1 } } },
  } as unknown as LevelDocument;
  const error = assertThrows(() => readOpenWorldSetting(level), ToyArtError);
  assertEquals(error.code, "TAE7503");
});
