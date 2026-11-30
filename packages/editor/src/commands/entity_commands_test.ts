/**
 * `spawnEntitiesCommand` with Prefab instance entries (M08 §5, §11): an entry with `$prefab`
 * spawns the Prefab under its Stable ID (children `<id>/<path>`), its own Components patch the
 * root, and undo removes the root and every child.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createGame } from "@toyart/engine";
import { dumpWorld, type EntityDocument, equalWorldDumps } from "@toyart/world";
import { memoryAssets, prefabFixtures } from "../../../world/src/test_support.ts";
import { entityByUid } from "./entity_values.ts";
import { spawnEntitiesCommand } from "./entity_commands.ts";

Deno.test("an instance entry spawns the Prefab with its Stable ID; undo removes it all", async () => {
  const game = createGame({ headless: true, assets: await memoryAssets(await prefabFixtures()) });
  await game.start();
  try {
    await game.assets.preload(["prefab.toy-crate"]);
    const world = game.world;
    const before = dumpWorld(world);
    const command = spawnEntitiesCommand([
      {
        id: "crate-9",
        $prefab: "prefab.toy-crate",
        transform: { position: { x: 3, y: 0, z: -2 } },
      } as unknown as EntityDocument,
      { id: "marker", transform: { position: { x: 1, y: 0, z: 0 } } } as EntityDocument,
    ]);
    command.do(world);
    const root = entityByUid(world, "crate-9");
    assertEquals(root?.transform?.position, { x: 3, y: 0, z: -2 });
    assertEquals(root?.prefabInstance?.prefab, "prefab.toy-crate");
    assertEquals(entityByUid(world, "crate-9/lid")?.prefabInstance?.path, "lid");
    assertEquals(entityByUid(world, "marker") !== undefined, true);

    command.undo(world);
    assertEquals(entityByUid(world, "crate-9"), undefined);
    assertEquals(entityByUid(world, "crate-9/lid"), undefined);
    assertEquals(equalWorldDumps(dumpWorld(world), before), true);
  } finally {
    game.stop();
  }
});
