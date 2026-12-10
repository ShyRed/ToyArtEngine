/**
 * Saving a freshly loaded demo Level reproduces its file (M04 §6.8, D4): load the Level document,
 * write the World back with `levelDocumentFromWorld` onto the loaded document and compare the
 * canonical text with `content/levels/<name>.level.json`. The Tabletop's Player switches the
 * Prefab's `characterController.movement` variant from `"platformer"` to `"topDown"` with a
 * one-key patch, which the save writes back in that short form. The committed file is compared in
 * the current Level format (a file one format behind differs only in `formatVersion`).
 *
 * Since M22 the Player and the mice are Toy Figures: the engine's `toyFigure` hook gives each a
 * `model`, an `animator` and a `toyFigureFace` at spawn, which the save writes as instance
 * overrides (unlike the implicit `grassBender`). The comparison leaves those three hook parts
 * out ({@link withoutToyFigureHookParts}); everything authored must round-trip unchanged.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import {
  type EntityDocument,
  formatDocument,
  type LevelDocument,
  levelDocumentFromWorld,
  levelFormat,
  migrateDocument,
} from "@toyart/engine";
import { type DemoLevelId, startDemo } from "./testing/demo_test_kit.ts";

/** Components the engine's `toyFigure` hook adds at spawn (M21 §15.2). */
const TOY_FIGURE_HOOK_PARTS = ["model", "animator", "toyFigureFace"] as const;

/** Prefabs whose instances are Toy Figures. */
const FIGURE_PREFABS = new Set(["prefab.windup-player", "prefab.windup-mouse"]);

/** `level` without the hook parts on Toy Figure instances (and their now unused versions). */
function withoutToyFigureHookParts(level: LevelDocument): LevelDocument {
  const entities = level.entities.map((entry) => {
    if (!FIGURE_PREFABS.has(entry.$prefab ?? "")) return entry;
    const stripped: Record<string, unknown> = { ...entry };
    for (const part of TOY_FIGURE_HOOK_PARTS) delete stripped[part];
    return stripped as EntityDocument;
  });
  const used = new Set(entities.flatMap((entry) => Object.keys(entry)));
  const componentVersions = Object.fromEntries(
    Object.entries(level.componentVersions).filter(([name]) =>
      !(TOY_FIGURE_HOOK_PARTS as readonly string[]).includes(name) || used.has(name)
    ),
  );
  return { ...level, componentVersions, entities };
}

/** Loads `id`, saves it onto the loaded document and returns the saved and the committed text. */
async function saveAfterLoad(
  id: DemoLevelId,
  file: string,
): Promise<{ saved: LevelDocument; committed: string }> {
  const game = await startDemo(id);
  const base = game.world.resource("level").document!;
  const saved = withoutToyFigureHookParts(levelDocumentFromWorld(game.world, { base }));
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

Deno.test("load -> levelDocumentFromWorld -> windowsill.level.json unchanged", async () => {
  const { saved, committed } = await saveAfterLoad("level.windowsill", "windowsill.level.json");
  assertEquals(formatDocument(saved), committed);
});
