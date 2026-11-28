/**
 * A missing or failed Prefab does not fail the Level (WLD-03, AST-13, M04 §6.5): its instance
 * spawns one placeholder Entity with the entry's own Components and `model { asset: "" }`, the
 * error is logged, its `$overrides` and references to its children are set aside (null) and listed
 * in TAE7308, and saving writes the original entry back unchanged.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { formatDocument } from "@toyart/assets";
import { captureLogs, type LevelDocument } from "@toyart/engine";
import { levelGame, yardLevel } from "./level_test_support.ts";
import { levelDocumentFromWorld } from "./save_level.ts";

const level = yardLevel({
  componentVersions: { camera: 1, mesh: 1, transform: 1 },
  entities: [
    {
      id: "ghost",
      $prefab: "prefab.not-there",
      transform: { position: { x: 1, y: 0, z: 2 } },
      $overrides: { lid: { mesh: { color: "ink" } } },
    },
    { id: "watcher", camera: { follow: "ghost/lid" } },
    { id: "crate-1", $prefab: "prefab.toy-crate" },
  ],
});

Deno.test("a missing Prefab becomes a placeholder Entity; overrides and child references are set aside", async () => {
  const text = formatDocument(level as unknown as LevelDocument);
  const { game } = await levelGame([JSON.parse(text)]);
  try {
    const logs = captureLogs();
    await game.loadLevel("level.yard");
    logs.dispose();
    const world = game.world;
    const ids = world.resource("stableIds");
    const ghost = world.get(ids.get("ghost")!)!;
    assertEquals(ghost.prefabInstance, { prefab: "prefab.not-there", path: "", unresolved: true });
    assertEquals(ghost.transform!.position, { x: 1, y: 0, z: 2 });
    assertEquals(ghost.model?.asset, "");
    assertEquals(world.get(ids.get("watcher")!)!.camera!.follow, null);
    assert(ids.get("crate-1/lid") !== undefined, "other instances still expand");
    assert(logs.records.some((record) => record.code === "TAE7401"));
    const warning = logs.records.find((record) => record.code === "TAE7308");
    assert(warning !== undefined);
    assert(warning.message.includes("prefab.not-there"));
    assert(warning.message.includes("$overrides.lid"));
    assert(warning.message.includes("camera.follow"));
    const saved = levelDocumentFromWorld(world, { base: world.resource("level").document! });
    assertEquals(formatDocument(saved), text);
  } finally {
    game.stop();
  }
});
