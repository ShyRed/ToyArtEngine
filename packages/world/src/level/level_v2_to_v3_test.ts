/**
 * Level format v3 (M08 §13.1): the v2 fixture migrates with zero dropped leaves and equals the
 * committed v3 file byte for byte; the new settings validate; bad values are TAE7201 problems.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { formatDocument, loadDocument, migrateDocument } from "@toyart/assets";
import {
  checkNoDroppedLeaves,
  isToyArtError,
  ToyArtError,
  type ValidationProblem,
} from "@toyart/core";
import { testdataUrl } from "../test_support.ts";
import type { LevelDocument } from "./level_document.ts";
import { levelFormat } from "./level_format.ts";
import { levelV2ToV3 } from "./level_v2_to_v3.ts";
import { levelV3ToV4 } from "./level_v3_to_v4.ts";
import { levelV4ToV5 } from "./level_v4_to_v5.ts";

const v2 = JSON.parse(await Deno.readTextFile(testdataUrl("level-v2.level.json")));
const expectedText = await Deno.readTextFile(testdataUrl("level-v2-migrated.level.json"));

Deno.test("the v2 fixture migrates to the committed (now v5) file, dropping nothing", () => {
  assertEquals(v2.formatVersion, 2);
  const problems: ValidationProblem[] = [];
  checkNoDroppedLeaves(
    v2,
    levelV2ToV3.migrate(structuredClone(v2)),
    levelV2ToV3,
    "level 2 -> 3",
    problems,
  );
  assertEquals(problems, []);
  const result = migrateDocument(levelFormat, v2, { checkLeaves: true });
  assertEquals(result.fromVersion, 2);
  assertEquals(result.steps, [levelV2ToV3.doc, levelV3ToV4.doc, levelV4ToV5.doc]);
  assertEquals(formatDocument(result.body as LevelDocument), expectedText);
});

Deno.test("the migration does not mutate its input", () => {
  const input = structuredClone(v2);
  const output = levelV2ToV3.migrate(input);
  assert(output !== input);
  assertEquals(input, v2);
});

Deno.test("v3 settings load; bad values are TAE7201", () => {
  const settings = {
    bounds: { min: { x: -10, y: -5, z: -10 }, max: { x: 10, y: 20, z: 10 } },
    killPlaneY: -8,
    cameraRig: "sideScroller",
    music: null,
    spawnPoint: "start",
  };
  const document = { ...JSON.parse(expectedText), settings };
  const loaded = loadDocument(levelFormat, document, { registry: null });
  assertEquals(loaded.settings?.cameraRig, "sideScroller");

  const bad = {
    bounds: { min: { x: 1, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } },
    killPlaneY: "low",
    cameraRig: "auto",
    music: 3,
    spawnPoint: "",
  };
  const error = assertThrows(
    () => loadDocument(levelFormat, { ...document, settings: bad }, { registry: null }),
    ToyArtError,
  );
  assert(isToyArtError(error));
  const paths = (error.problems ?? []).map((problem) => problem.path).sort();
  assertEquals(paths, [
    "settings.bounds",
    "settings.cameraRig",
    "settings.killPlaneY",
    "settings.music",
    "settings.spawnPoint",
  ]);
});
