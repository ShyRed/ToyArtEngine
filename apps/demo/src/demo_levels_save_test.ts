/**
 * Saving a freshly loaded demo Level reproduces its file (M04 §6.8, D4): load the Level document,
 * write the World back with `levelDocumentFromWorld` onto the loaded document and compare the
 * canonical text with `content/levels/<name>.level.json`. The Tabletop's Player switches the
 * Prefab's `characterController.movement` variant from `"platformer"` to `"topDown"` with a
 * one-key patch, which the save writes back in that short form. The committed file is compared in
 * the current Level format (a file one format behind differs only in `formatVersion`).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import {
  formatDocument,
  type LevelDocument,
  levelDocumentFromWorld,
  levelFormat,
  migrateDocument,
} from "@toyart/engine";
import { type DemoLevelId, startDemo } from "./testing/demo_test_kit.ts";

/** Loads `id`, saves it onto the loaded document and returns the saved and the committed text. */
async function saveAfterLoad(
  id: DemoLevelId,
  file: string,
): Promise<{ saved: LevelDocument; committed: string }> {
  const game = await startDemo(id);
  const base = game.world.resource("level").document!;
  const saved = levelDocumentFromWorld(game.world, { base });
  game.stop();
  const text = await Deno.readTextFile(new URL(`../content/levels/${file}`, import.meta.url));
  const committed = formatDocument(migrateDocument(levelFormat, JSON.parse(text)).body);
  return { saved, committed };
}

Deno.test("load -> levelDocumentFromWorld -> shelf-one.level.json unchanged", async () => {
  const { saved, committed } = await saveAfterLoad("level.shelf-one", "shelf-one.level.json");
  assertEquals(formatDocument(saved), committed);
});

Deno.test("load -> levelDocumentFromWorld -> tabletop.level.json unchanged (variant tag patch kept short)", async () => {
  const { saved, committed } = await saveAfterLoad("level.tabletop", "tabletop.level.json");
  const player = saved.entities.find((entry) => entry.id === "player")!;
  assertEquals(player.characterController, { movement: { mode: "topDown" } });
  assertEquals(formatDocument(saved), committed);
});
