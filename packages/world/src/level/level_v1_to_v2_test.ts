/**
 * Exit criterion 2, second half (WLD-05, D3, M04 §6.2): the formatVersion 1 fixture migrates with
 * zero dropped leaves, equals `level-v1-migrated.level.json` byte for byte, loads and spawns; a
 * broken copy of the step that forgets `styleTransition` fails with TAE7204 naming
 * `styleTransition.durationS`, although an equal value (1.5) survives elsewhere in the fixture.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import {
  defineDocumentFormat,
  formatDocument,
  loadDocument,
  migrateDocument,
} from "@toyart/assets";
import {
  checkNoDroppedLeaves,
  isToyArtError,
  ToyArtError,
  type ValidationProblem,
} from "@toyart/core";
import { createGame } from "@toyart/engine";
import { testdataUrl } from "../test_support.ts";
import type { LevelDocument } from "./level_document.ts";
import { levelFormat } from "./level_format.ts";
import { kebabId, levelV1ToV2 } from "./level_v1_to_v2.ts";
import { levelV2ToV3 } from "./level_v2_to_v3.ts";
import { levelV3ToV4 } from "./level_v3_to_v4.ts";
import { levelV4ToV5 } from "./level_v4_to_v5.ts";

const v1 = JSON.parse(await Deno.readTextFile(testdataUrl("level-v1.level.json")));
const expectedText = await Deno.readTextFile(testdataUrl("level-v1-migrated.level.json"));

Deno.test("the v1 fixture migrates with zero dropped leaves and equals the committed current file", () => {
  assertEquals(v1.formatVersion, 1);
  assertEquals(v1.entities.length, 42);
  const problems: ValidationProblem[] = [];
  const migrated = levelV1ToV2.migrate(structuredClone(v1));
  checkNoDroppedLeaves(v1, migrated, levelV1ToV2, "level 1 -> 2", problems);
  assertEquals(problems, []);
  const result = migrateDocument(levelFormat, v1, { checkLeaves: true });
  assertEquals(result.fromVersion, 1);
  assertEquals(result.steps, [
    levelV1ToV2.doc,
    levelV2ToV3.doc,
    levelV3ToV4.doc,
    levelV4ToV5.doc,
  ]);
  assertEquals(formatDocument(result.body as LevelDocument), expectedText);
});

Deno.test("ids follow §6.2: Root, emoji, 60 characters, a/b and the gear trio", () => {
  const migrated = JSON.parse(expectedText) as LevelDocument;
  const ids = migrated.entities.map((entry) => entry.id);
  assertEquals(ids.slice(3, 10), [
    "entity-4",
    "entity-5",
    "a-very-long-display-name-for-the-toy-she",
    "a-b",
    "gear",
    "gear-3",
    "gear-2",
  ]);
  assertEquals(new Set(ids).size, 42);
  assertEquals(migrated.id, "level.shelf-one");
  assertEquals(migrated.settings, {
    perspective: "full3d",
    style: "diorama",
    styleTransition: { durationS: 1.5, ease: "easeInOutSine" },
  });
  assertEquals(kebabId("shelfOne"), "shelf-one");
  assertEquals(kebabId("Crème Brûlée!"), "creme-brulee");
  assertEquals(kebabId("--x--"), "x");
});

Deno.test("names that fold to constructor or prototype get entity-<n> ids", () => {
  const body = {
    name: "reserved",
    entities: [{ name: { value: "Constructor" } }, { name: { value: "prototype" } }],
  };
  const migrated = levelV1ToV2.migrate(body) as { entities: { id: string }[] };
  assertEquals(migrated.entities.map((entry) => entry.id), ["entity-1", "entity-2"]);
});

Deno.test("a broken step that forgets styleTransition fails with TAE7204 naming its leaf", () => {
  const broken = {
    ...levelV1ToV2,
    migrate(body: Record<string, unknown>) {
      const { styleTransition: _dropped, ...rest } = body;
      return levelV1ToV2.migrate(rest);
    },
  };
  const problems: ValidationProblem[] = [];
  checkNoDroppedLeaves(v1, broken.migrate(structuredClone(v1)), broken, "level 1 -> 2", problems);
  assert(problems.some((p) => p.path === "styleTransition.durationS"), JSON.stringify(problems));
  const format = defineDocumentFormat({
    ...levelFormat,
    type: "brokenLevel",
    migrations: [broken, levelV2ToV3, levelV3ToV4, levelV4ToV5],
  });
  const error = assertThrows(
    () => migrateDocument(format, { ...v1, type: "brokenLevel" }),
    ToyArtError,
  );
  assert(isToyArtError(error, "TAE7204"));
});

Deno.test("the migrated Level loads against the Game's registry and spawns", async () => {
  const game = createGame({ headless: true });
  await game.start();
  try {
    const document = loadDocument(levelFormat, v1, { registry: game.world.registry });
    assertEquals(document.formatVersion, 5);
    await game.loadLevel(document);
    assertEquals(game.world.size, 42);
    const ids = game.world.resource("stableIds");
    assert(ids.get("gear-3") !== undefined);
    assertEquals(game.world.resource("level").current, "shelfOne");
  } finally {
    game.stop();
  }
});
