/**
 * Clearing an optional field (M04 §4.2): an instance patch's `null` on an optional field unsets it
 * (`model.texture` set by the Prefab); saving writes the `null` back and save -> load keeps it
 * cleared. `spawnPrefab` patches clear the same way.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { formatDocument } from "@toyart/assets";
import { captureLogs, createGame, type LevelDocument } from "@toyart/engine";
import { levelDocumentFromWorld } from "../level/save_level.ts";
import { memoryAssets } from "../test_support.ts";
import { spawnPrefab } from "./spawn_prefab.ts";

const textured = {
  type: "prefab",
  formatVersion: 1,
  id: "prefab.textured",
  componentVersions: { model: 1, transform: 1 },
  entities: [{
    id: "root",
    transform: {},
    model: { asset: "mesh.toy-block", texture: "texture.felt-dots" },
  }],
};

const level = {
  type: "level",
  formatVersion: 2,
  id: "level.plain",
  name: "plain",
  componentVersions: { model: 1 },
  entities: [
    { id: "block", $prefab: "prefab.textured", model: { texture: null } },
    { id: "kept", $prefab: "prefab.textured" },
  ],
};

Deno.test("an instance clears model.texture; save writes null; save -> load keeps it cleared", async () => {
  const text = formatDocument(level as unknown as LevelDocument);
  const game = createGame({
    headless: true,
    assets: await memoryAssets([textured, JSON.parse(text)]),
  });
  await game.start();
  const logs = captureLogs();
  try {
    await game.loadLevel("level.plain");
    const world = game.world;
    const ids = world.resource("stableIds");
    assertEquals(world.get(ids.get("block")!)!.model!.texture, undefined);
    assertEquals(world.get(ids.get("kept")!)!.model!.texture, "texture.felt-dots");
    const saved = levelDocumentFromWorld(world, { base: world.resource("level").document! });
    assertEquals(saved.entities[0], {
      id: "block",
      $prefab: "prefab.textured",
      model: { texture: null },
    } as never);
    assertEquals(formatDocument(saved), text);
    await game.loadLevel(JSON.parse(formatDocument(saved)));
    assertEquals(world.get(ids.get("block")!)!.model!.texture, undefined);

    const spawned = world.get(
      spawnPrefab(world, "prefab.textured", { patch: { model: { texture: null } } as never }),
    )!;
    assertEquals(spawned.model!.texture, undefined);
    assertEquals(spawned.model!.asset, "mesh.toy-block");
  } finally {
    logs.dispose();
    game.stop();
  }
});
