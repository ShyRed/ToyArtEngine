/**
 * M10 contract §6.5, §12.3 in a headless World with the fake client: `onEntityMessage` handlers
 * run inside `net.receive` with the World, the bound Entity, the decoded payload and the sender;
 * deliveries for unbound Net Ids are dropped; a message to an Entity this client owns is delivered
 * locally in the next `net.receive` without being sent; offline nothing registers.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { EntityId } from "@toyart/core";
import { encodePayload } from "../game/descriptors.ts";
import { TestBump, type TestBumpMessage } from "../testing/fake_game_protocol.ts";
import { onEntityMessage } from "./entity_messages.ts";
import {
  createReplicationTestGame,
  spawnLocalPlayer,
  spawnNetworked,
  testSnapshot,
  testSpawn,
} from "./testing_world.ts";

type Seen = [EntityId, TestBumpMessage, number];

Deno.test("deliveries run the handlers in net.receive with the bound Entity", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    const player = spawnLocalPlayer(world);
    const crate = spawnNetworked(world, "crate-1", 2);
    const seen: Seen[] = [];
    const off = onEntityMessage(world, TestBump, (_world, entity, payload, from) => {
      seen.push([entity, payload, from]);
    });
    client.enterRoom(1, 7);
    client.deliver(
      "Snapshot",
      testSnapshot({ full: true, spawns: [testSpawn({ netId: 5, stableId: "crate-1" })] }),
    );
    simulation.step(1);
    const deliver = (netId: number, x: number) =>
      client.deliver("EntityMessageDelivery", {
        serverTick: 3,
        fromPlayerId: 2,
        netId,
        messageTag: TestBump.tag,
        payload: encodePayload(TestBump.payload, { x, z: 0 }),
      });
    deliver(7, 1); // the Player Character
    deliver(5, 2); // the bound crate
    deliver(99, 3); // unbound: dropped
    assertEquals(seen, [], "nothing runs outside net.receive");
    simulation.step(1);
    assertEquals(seen, [[player, { x: 1, z: 0 }, 2], [crate, { x: 2, z: 0 }, 2]]);
    off();
    deliver(7, 4);
    simulation.step(1);
    assertEquals(seen.length, 2);
  } finally {
    game.dispose();
  }
});

Deno.test("a message to an owned Entity is delivered locally in the next net.receive", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    const player = spawnLocalPlayer(world);
    const seen: Seen[] = [];
    onEntityMessage(world, TestBump, (_world, entity, payload, from) => {
      seen.push([entity, payload, from]);
    });
    client.enterRoom(1, 7);
    simulation.step(1);
    client.sendEntityMessage(7, TestBump, { x: 5, z: 5 });
    assertEquals(client.sentOf("EntityMessage"), [], "not sent");
    simulation.step(1);
    assertEquals(seen, [[player, { x: 5, z: 5 }, 1]]);

    client.sendEntityMessage(42, TestBump, { x: 1, z: 1 });
    assertEquals(client.sentOf("EntityMessage").length, 1, "another Entity: sent");
  } finally {
    game.dispose();
  }
});
