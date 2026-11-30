/**
 * Level management (M08 §13.2): names, the New-Level document, create/duplicate/rename/delete
 * against an in-memory documents store, and the Level settings commands and lines.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Vec3 } from "@toyart/core";
import type { LevelDocument } from "@toyart/world";
import { createMemoryDocuments } from "../save/memory_documents.ts";
import type { EditorCommandLike, LevelSettingsV3 } from "../save/seams.ts";
import { testWorld } from "../save/test_world.ts";
import {
  copyNameOf,
  createLevel,
  deleteLevel,
  duplicateLevel,
  listLevels,
  renameLevel,
} from "./level_management.ts";
import { drawLevelSettings, levelSettingsCommand } from "./level_settings_model.ts";
import {
  camelNameOf,
  levelNameProblem,
  newLevelDocument,
  normalizeBlend,
  styleOfBlend,
} from "./new_level.ts";

const registry = testWorld().registry;

Deno.test("Level names are kebab case; ids and document names follow", () => {
  assertEquals(levelNameProblem("toy-yard"), null);
  assert(levelNameProblem("Toy Yard") !== null);
  assert(levelNameProblem("toy--yard") !== null);
  assert(levelNameProblem("") !== null);
  assertEquals(camelNameOf("toy-yard-2"), "toyYard2");
});

Deno.test("blends normalise and a single preset becomes its id", () => {
  assertEquals(normalizeBlend({ diorama: 3, storybook: 1, other: 0 }), {
    diorama: 0.75,
    storybook: 0.25,
  });
  assertEquals(normalizeBlend({ diorama: 0 }), null);
  assertEquals(styleOfBlend({ storybook: 2 }), "storybook");
  assertEquals(styleOfBlend({ diorama: 1, storybook: 1 }), {
    blend: { diorama: 0.5, storybook: 0.5 },
  });
});

Deno.test("a new Level is v3 with its settings, a ground and a default spawn point", () => {
  const document = newLevelDocument(
    { name: "toy-yard", perspective: "sideScroller", blend: { storybook: 1 } },
    registry,
  );
  assertEquals(document.id, "level.toy-yard");
  assertEquals(document.name, "toyYard");
  assertEquals(document.formatVersion as number, 3);
  assertEquals(document.settings as unknown, {
    perspective: "sideScroller",
    style: "storybook",
    spawnPoint: "default",
  });
  assertEquals(document.entities.map((entry) => entry.id), ["ground", "spawn"]);
  assertEquals(Object.keys(document.componentVersions), [
    "collider",
    "mesh",
    "spawnPoint",
    "transform",
  ]);
});

Deno.test("create, list, duplicate, rename and delete Levels", async () => {
  const documents = createMemoryDocuments({ "prefab.crate": "{}\n" });
  const yard = newLevelDocument(
    { name: "yard", perspective: "topDown", blend: { diorama: 1 } },
    registry,
  );
  assertEquals((await createLevel(documents, yard)).ok, true);
  assertEquals((await createLevel(documents, yard)).ok, false, "creating twice fails");

  const copy = await duplicateLevel(documents, "level.yard");
  assertEquals(copy.ok && copy.id, "level.yard-copy");
  const second = await duplicateLevel(documents, "level.yard");
  assertEquals(second.ok && second.id, "level.yard-copy-2");
  const copied = JSON.parse((await documents.get("level.yard-copy"))!.text) as LevelDocument;
  assertEquals(copied.name, "yardCopy");

  const current = (await documents.get("level.yard"))!;
  const renamed = await renameLevel(documents, {
    id: "level.yard",
    revision: current.revision,
    text: current.text,
    newName: "garden",
  });
  assert(renamed.ok && renamed.message.includes("Level Portals"));
  assertEquals((await listLevels(documents)).map((info) => info.id), [
    "level.garden",
    "level.yard-copy",
    "level.yard-copy-2",
  ]);

  const stale = await deleteLevel(documents, "level.garden", "r0");
  assertEquals(stale.ok ? "" : stale.code, "TAE9602");
  const garden = (await documents.get("level.garden"))!;
  assertEquals((await deleteLevel(documents, "level.garden", garden.revision)).ok, true);
  assertEquals(await documents.get("level.garden"), null);
});

Deno.test("copyNameOf skips taken copies", () => {
  assertEquals(copyNameOf("a", new Set()), "a-copy");
  assertEquals(copyNameOf("a", new Set(["level.a-copy", "level.a-copy-2"])), "a-copy-3");
});

Deno.test("a valid settings patch becomes one setLevelSettingsCommand; invalid ones do not", () => {
  const patches: Partial<LevelSettingsV3>[] = [];
  const factories = {
    setLevelSettingsCommand(patch: Partial<LevelSettingsV3>): EditorCommandLike {
      patches.push(patch);
      return { label: "Level settings", do() {}, undo() {} };
    },
  };
  assertEquals(levelSettingsCommand(factories, { killPlaneY: -12 }).ok, true);
  const bad = levelSettingsCommand(factories, {
    bounds: { min: { x: 5, y: 0, z: 0 }, max: { x: 0, y: 1, z: 1 } },
    killPlaneY: Number.NaN,
    spawnPoint: "",
    music: "not an id",
  });
  assertEquals(bad.ok ? [] : Object.keys(bad.problems).sort(), [
    "bounds",
    "killPlaneY",
    "music",
    "spawnPoint",
  ]);
  assertEquals(patches, [{ killPlaneY: -12 }]);
});

Deno.test("bounds draw as a box and the kill plane as four lines inside them", () => {
  const boxes: [Vec3, Vec3][] = [];
  const lines: [Vec3, Vec3][] = [];
  drawLevelSettings({
    box: (center, size) => void boxes.push([center, size]),
    line: (from, to) => void lines.push([from, to]),
  }, {
    bounds: { min: { x: -10, y: -5, z: -2 }, max: { x: 10, y: 15, z: 2 } },
    killPlaneY: -5,
  });
  assertEquals(boxes, [[{ x: 0, y: 5, z: 0 }, { x: 20, y: 20, z: 4 }]]);
  assertEquals(lines.length, 4);
  assertEquals(lines[0], [{ x: -10, y: -5, z: -2 }, { x: 10, y: -5, z: -2 }]);
});
