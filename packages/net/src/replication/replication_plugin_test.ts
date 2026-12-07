/**
 * The `net` Plugin's owned side (M09 contract §10.2, §10.5, §10.6, §15.2 C2) in a headless World
 * with the fake client: registration of the local Player Character, Owned Update contents and
 * rate, the teleport hint, blob change detection, leaving a Room, TAE8108 and dispose. Remote
 * Copies are covered in `remote_copies_test.ts`.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { createSimulation, defineComponent, field, isToyArtError } from "@toyart/core";
import { type OwnedUpdate } from "../generated/protocol.g.ts";
import { encodeMessage, encodeMessageJson } from "../generated/protocol_codec.g.ts";
import { MessagePackReader } from "../wire/msgpack_reader.ts";
import { decodeValue } from "../wire/value_codec.ts";
import { CLIENT_DECODE_LIMITS } from "../wire/wire_limits.ts";
import { dequantizePosition } from "./quantize.ts";
import { createReplicationPlugin } from "./replication_plugin.ts";
import { replicationOf } from "./replication_view.ts";
import { FakeRealtimeClient } from "./testing_fake_client.ts";
import {
  componentsOf,
  createReplicationTestGame,
  HERO_PREFAB,
  spawnLocalPlayer,
  TEST_LEVEL,
} from "./testing_world.ts";

/** The single owned Entity state of an update. */
function only(update: OwnedUpdate) {
  assertEquals(update.entities.length, 1);
  return update.entities[0];
}

/** The decoded blobs of an owned state by Component name. */
function blobsByName(
  client: FakeRealtimeClient,
  update: OwnedUpdate,
): Record<string, Record<string, unknown>> {
  const result: Record<string, Record<string, unknown>> = {};
  for (const blob of only(update).components) {
    const name = client.components.nameOf(blob.componentId)!;
    result[name] = decodeValue(blob.data, CLIENT_DECODE_LIMITS) as Record<string, unknown>;
  }
  return result;
}

Deno.test("the local Player Character is registered with the Room's playerNetId", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client } = game;
    const player = spawnLocalPlayer(world);
    game.simulation.step(1);
    assertEquals(componentsOf(world, player).netEntity, undefined, "no Room: no registration");
    client.enterRoom(3, 7);
    game.simulation.step(1);
    assertEquals(componentsOf(world, player).netEntity, { netId: 7, owner: 3, prefab: "" });
    assertEquals(replicationOf(world)!.ownedNetIds, [7]);
    assertEquals(client.declared, ["characterState", "toyBadge"]);
  } finally {
    game.dispose();
  }
});

Deno.test("owned updates go out at the server rate with Level and Prefab on the first only", async () => {
  const game = await createReplicationTestGame({ replication: { playerPrefab: HERO_PREFAB } });
  try {
    const { world, client } = game;
    const player = spawnLocalPlayer(world, 3.25);
    client.enterRoom(3, 7);
    game.simulation.step(6); // 60 Hz Ticks, 20 Hz server: an update every 3 Ticks
    const updates = client.ownedUpdates();
    assertEquals(updates.length, 2);
    assertEquals(updates.map((update) => update.clientSeq), [1, 2]);
    assertEquals(updates[0].playerId, 3);
    const first = only(updates[0]);
    assertEquals(first.netId, 7);
    assertEquals(first.level, TEST_LEVEL);
    assertEquals(first.prefab, HERO_PREFAB);
    assertEquals(first.teleport, false);
    const position = dequantizePosition(first.transform, 64, { x: 0, y: 0, z: 0 });
    assertEquals(position, { x: 3.25, y: 1, z: 0 });
    const second = only(updates[1]);
    assertEquals(second.level, null);
    assertEquals(second.prefab, null);
    // A Level change is sent again.
    game.level = "level.next";
    game.simulation.step(3);
    assertEquals(only(client.ownedUpdates()[2]).level, "level.next");
    assert(componentsOf(world, player).netEntity !== undefined);
  } finally {
    game.dispose();
  }
});

Deno.test("the Prefab instance root's Prefab wins over playerPrefab", async () => {
  const game = await createReplicationTestGame({ replication: { playerPrefab: "prefab.other" } });
  try {
    const { world, client } = game;
    const player = spawnLocalPlayer(world);
    world.add(world.get(player)!, "prefabInstance", { prefab: HERO_PREFAB, path: "" });
    client.enterRoom(1, 2);
    game.simulation.step(1);
    assertEquals(only(client.ownedUpdates()[0]).prefab, HERO_PREFAB);
    assertEquals(componentsOf(world, player).netEntity, {
      netId: 2,
      owner: 1,
      prefab: HERO_PREFAB,
    });
  } finally {
    game.dispose();
  }
});

Deno.test("a move of more than 5 m between updates sets the teleport hint", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client } = game;
    const player = spawnLocalPlayer(world);
    client.enterRoom();
    game.simulation.step(3);
    const transform = world.get(player)!.transform!;
    transform.position.x += 4.9;
    game.simulation.step(3);
    transform.position.x += 5.1;
    game.simulation.step(3);
    assertEquals(client.ownedUpdates().map((update) => only(update).teleport), [
      false,
      false,
      true,
    ]);
  } finally {
    game.dispose();
  }
});

Deno.test("the first update after a resumed connection carries the teleport hint", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client } = game;
    const player = spawnLocalPlayer(world);
    client.enterRoom();
    game.simulation.step(3);
    // A teleport whose hinted update leaves on a connection that then drops (a resync): the server
    // may never see it and still holds the old pose.
    world.get(player)!.transform!.position.x += 20_000;
    game.simulation.step(3);
    client.dropConnection();
    client.connectNow();
    game.simulation.step(3);
    game.simulation.step(3);
    const updates = client.ownedUpdates().map((update) => only(update));
    assertEquals(updates.map((entity) => entity.teleport), [false, true, true, false]);
    assertEquals(updates[2].velocity, { x: 0, y: 0, z: 0 });
    const resumed = dequantizePosition(updates[2].transform, 64, { x: 0, y: 0, z: 0 });
    assertEquals(Math.round(resumed.x), 20_000);
  } finally {
    game.dispose();
  }
});

Deno.test("a new Player Character far away under the same Net Id carries the teleport hint", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client } = game;
    const first = spawnLocalPlayer(world, 0);
    client.enterRoom(3, 7);
    game.simulation.step(3);
    assertEquals(client.ownedUpdates().length, 1);
    // A Level reload: the old Player Character goes, a new one spawns 20 m away in another Level.
    world.despawn(world.get(first)!);
    const second = spawnLocalPlayer(world, 20);
    world.remove(world.get(second)!, "toyBadge" as never);
    game.level = "level.b";
    game.simulation.step(1);
    const updates = client.ownedUpdates();
    assertEquals(updates.length, 2);
    const next = only(updates[1]);
    assertEquals(next.netId, 7);
    assertEquals(next.teleport, true);
    assertEquals(next.level, "level.b");
    assertEquals(next.velocity, { x: 0, y: 0, z: 0 });
    assertEquals(next.removedComponents, [client.components.idOf("toyBadge")]);
    assertEquals(componentsOf(world, second).netEntity, { netId: 7, owner: 3, prefab: "" });
  } finally {
    game.dispose();
  }
});

Deno.test("blobs are sent when their bytes change, and removals are listed", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client } = game;
    const player = spawnLocalPlayer(world);
    client.enterRoom();
    game.simulation.step(3);
    const first = client.ownedUpdates()[0];
    const blobs = blobsByName(client, first);
    assertEquals(Object.keys(blobs).sort(), ["characterState", "toyBadge"]);
    assertEquals(blobs.toyBadge, { label: "me", hue: 120, friend: null });
    // Nothing changed: no blobs.
    game.simulation.step(3);
    assertEquals(only(client.ownedUpdates()[1]).components, []);
    // One field of one Component changed: only that blob.
    (componentsOf(world, player).toyBadge as { hue: number }).hue = 200;
    game.simulation.step(3);
    assertEquals(Object.keys(blobsByName(client, client.ownedUpdates()[2])), ["toyBadge"]);
    // Removed: listed once by id.
    world.remove(world.get(player)!, "toyBadge" as never);
    game.simulation.step(6);
    const updates = client.ownedUpdates();
    assertEquals(only(updates[3]).removedComponents, [client.components.idOf("toyBadge")]);
    assertEquals(only(updates[4]).removedComponents, []);
  } finally {
    game.dispose();
  }
});

Deno.test("a Welcome (resume) sends Level, Prefab and every blob again", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client } = game;
    spawnLocalPlayer(world);
    client.enterRoom();
    game.simulation.step(6);
    client.deliver("Welcome", {} as never);
    game.simulation.step(3);
    const resent = only(client.ownedUpdates()[2]);
    assertEquals(resent.level, TEST_LEVEL);
    assertEquals(resent.prefab, "");
    assertEquals(resent.components.length, 2);
  } finally {
    game.dispose();
  }
});

Deno.test("an entity reference in a blob travels as the target's Stable ID", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client } = game;
    const friend = world.spawn({ uid: { value: "friend-1" }, transform: {} });
    const player = spawnLocalPlayer(world);
    (componentsOf(world, player).toyBadge as { friend: number | null }).friend = friend.id;
    client.enterRoom();
    game.simulation.step(1);
    const blob = only(client.ownedUpdates()[0]).components.find((entry) =>
      entry.componentId === client.components.idOf("toyBadge")
    )!;
    const reader = new MessagePackReader(blob.data, CLIENT_DECODE_LIMITS);
    assertEquals(reader.peekType(), "map");
    assertEquals(
      (decodeValue(blob.data, CLIENT_DECODE_LIMITS) as { friend: unknown }).friend,
      "friend-1",
    );
  } finally {
    game.dispose();
  }
});

Deno.test("leaving the Room stops sending and removes the local netEntity", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client } = game;
    const player = spawnLocalPlayer(world);
    client.enterRoom();
    game.simulation.step(3);
    client.leaveRoomNow();
    game.simulation.step(6);
    assertEquals(client.ownedUpdates().length, 1);
    assertEquals(componentsOf(world, player).netEntity, undefined);
    assertEquals(replicationOf(world)!.ownedNetIds, []);
  } finally {
    game.dispose();
  }
});

Deno.test("an unregistered replicated Component name fails with TAE8108", () => {
  const client = new FakeRealtimeClient();
  const error = assertThrows(() =>
    createSimulation({
      plugins: [createReplicationPlugin({
        client,
        replicate: ["toyBadgee"],
        findPlayerCharacter: () => null,
        currentLevel: () => "",
      })],
    })
  );
  assert(isToyArtError(error) && error.code === "TAE8108", String(error));
});

Deno.test("dispose unsubscribes from the client and detaches the view", async () => {
  const game = await createReplicationTestGame();
  const { world, client } = game;
  assert(client.handlerCount > 0);
  assert(replicationOf(world) !== null);
  game.dispose();
  assertEquals(client.handlerCount, 0);
  assertEquals(replicationOf(world), null);
});

/** A Game Component holding one long string (a blob of about `text.length` bytes). */
function bigComponent(name: string) {
  return defineComponent(name, {
    doc: "Test Game Component with a long string.",
    fields: { text: field.string({ maxLength: 4000 }) },
  });
}

for (const encoding of ["msgpack", "json"] as const) {
  Deno.test(`owned updates stay within maxMessageBytes and deliver every blob later (${encoding})`, async () => {
    const names = ["bigA", "bigB", "bigC", "bigD", "bigE"];
    const game = await createReplicationTestGame({
      components: names.map(bigComponent),
      replication: { replicate: ["characterState", "toyBadge", ...names] },
    });
    try {
      const { world, client } = game;
      client.encoding = encoding;
      const player = spawnLocalPlayer(world);
      for (const name of names) {
        world.add(world.get(player)!, name as never, { text: name.repeat(750) } as never);
      }
      client.connectNow({ maxMessageBytes: 8192 });
      client.enterRoom();
      game.simulation.step(3 * 8);
      const updates = client.ownedUpdates();
      const delivered = new Set<string>();
      for (const update of updates) {
        const size = encoding === "json"
          ? new TextEncoder().encode(encodeMessageJson({ type: "OwnedUpdate", data: update }))
            .length
          : encodeMessage({ type: "OwnedUpdate", data: update }).length;
        assert(size <= 8192, `an OwnedUpdate of ${size} bytes`);
        for (const blob of only(update).components) {
          delivered.add(client.components.nameOf(blob.componentId)!);
        }
      }
      assert(
        only(updates[0]).components.length < names.length + 2,
        "the first update carried everything",
      );
      assertEquals([...delivered].sort(), ["characterState", "toyBadge", ...names].sort());
    } finally {
      game.dispose();
    }
  });
}
