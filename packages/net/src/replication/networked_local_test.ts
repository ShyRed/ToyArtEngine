/**
 * `makeNetworkedLocal` (M10 §12.3): a bound networked Entity becomes local and is bound again at
 * the next Tick of replication.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { EntityId, World } from "@toyart/core";
import { makeNetworkedLocal } from "./networked_local.ts";
import {
  componentsOf,
  createReplicationTestGame,
  spawnLocalPlayer,
  spawnNetworked,
  testSnapshot,
  testSpawn,
} from "./testing_world.ts";

function bodyKind(world: World, id: EntityId): string {
  return (componentsOf(world, id).rigidBody as { kind: string }).kind;
}

Deno.test("makeNetworkedLocal restores the body kind and replication binds it again", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    spawnLocalPlayer(world);
    const crate = spawnNetworked(world, "crate-1", 3);
    client.enterRoom(1, 1);
    const spawn = testSpawn({ netId: 5, ownerPlayerId: 2, stableId: "crate-1" });
    client.deliver("Snapshot", testSnapshot({ full: true, spawns: [spawn] }));
    simulation.step(1);
    assertEquals(bodyKind(world, crate), "kinematicPosition");

    makeNetworkedLocal(world, world.get(crate)!);
    world.flush();
    assertEquals(componentsOf(world, crate).netRemote, undefined);
    assertEquals(componentsOf(world, crate).netEntity, undefined);
    assertEquals(bodyKind(world, crate), "dynamic");

    simulation.step(1);
    assertEquals(componentsOf(world, crate).netEntity, { netId: 5, owner: 2, prefab: "" });
    assertEquals(componentsOf(world, crate).netRemote, { restoreKind: "dynamic" });
    assertEquals(bodyKind(world, crate), "kinematicPosition");
  } finally {
    game.dispose();
  }
});
