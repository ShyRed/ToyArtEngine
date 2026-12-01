/**
 * M10 contract §6, §11, §12.2 on the real client over the fake server: ownership requests and
 * releases resolve with the server's answer, `ownsNetId` follows the server's messages, Entity
 * messages reach the Owner through the server (or locally when this client owns the Entity), and
 * the Level flow goes loading → waiting → idle.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { EntityMessageDelivery, NetTransform } from "../generated/protocol.g.ts";
import { decodePayload } from "../game/descriptors.ts";
import { TestBump } from "../testing/fake_game_protocol.ts";
import { createFakeRealtimeRig } from "../testing/fake_realtime_rig.ts";
import type { RealtimeClient } from "./realtime_types.ts";

type Rig = ReturnType<typeof createFakeRealtimeRig>;

const AT: NetTransform = { chunkX: 0, chunkZ: 0, x: 1000, y: 0, z: 0, rotation: 0 };

async function pair(rig: Rig): Promise<[RealtimeClient, RealtimeClient]> {
  const clients = [await rig.connected(), await rig.connected()] as const;
  for (const client of clients) {
    const joining = client.quickJoin("level.yard");
    await rig.clock.advance(0);
    await joining;
  }
  return [clients[0], clients[1]];
}

function crate(rig: Rig, client: RealtimeClient, transferable = true): number {
  return rig.server.room(client.room!.info.roomId)!.spawn({
    stableId: "crate-1",
    networked: { delegated: false, transferable },
    transform: AT,
  });
}

Deno.test("the first request wins; the second sees it held; a release gives it back", async () => {
  const rig = createFakeRealtimeRig();
  const [a, b] = await pair(rig);
  try {
    const netId = crate(rig, a);
    const first = a.requestOwnership(netId);
    const second = b.requestOwnership(netId);
    await rig.clock.advance(0);
    assertEquals(await first, {
      granted: true,
      ownerPlayerId: a.room!.playerId,
      reason: "requested",
      code: "",
    });
    assertEquals(await second, {
      granted: false,
      ownerPlayerId: a.room!.playerId,
      reason: "denied",
      code: "TAE8927",
    });
    assertEquals([a.ownsNetId(netId), b.ownsNetId(netId)], [true, false]);
    // The request ids share the Room request counter (the quick join used 1).
    assertEquals(rig.server.receivedOf("RequestOwnership").map((r) => r.requestId), [2, 2]);

    const released = a.releaseOwnership(netId);
    await rig.clock.advance(0);
    assertEquals(await released, { granted: true, ownerPlayerId: 0, reason: "released", code: "" });
    assertEquals(a.ownsNetId(netId), false);
    const denied = b.releaseOwnership(netId);
    await rig.clock.advance(0);
    assertEquals((await denied).code, "TAE8930");
  } finally {
    a.close();
    b.close();
  }
});

Deno.test("a non-transferable Entity is denied with TAE8926", async () => {
  const rig = createFakeRealtimeRig();
  const [a, b] = await pair(rig);
  try {
    const netId = crate(rig, a, false);
    const answer = a.requestOwnership(netId);
    await rig.clock.advance(0);
    assertEquals((await answer).code, "TAE8926");
    assertEquals(a.ownsNetId(netId), false);
  } finally {
    a.close();
    b.close();
  }
});

Deno.test("Entity messages go to the Owner through the server, or locally when owned", async () => {
  const rig = createFakeRealtimeRig();
  const [a, b] = await pair(rig);
  try {
    const netId = crate(rig, a);
    const granted = a.requestOwnership(netId);
    await rig.clock.advance(0);
    await granted;
    const deliveries: [string, EntityMessageDelivery][] = [];
    a.on("EntityMessageDelivery", (delivery) => deliveries.push(["a", delivery]));
    b.on("EntityMessageDelivery", (delivery) => deliveries.push(["b", delivery]));

    b.sendEntityMessage(netId, TestBump, { x: 2, z: -1 });
    await rig.clock.advance(0);
    assertEquals(deliveries.length, 1);
    const [to, delivery] = deliveries[0];
    assertEquals([to, delivery.fromPlayerId, delivery.netId], ["a", b.room!.playerId, netId]);
    assertEquals(decodePayload(TestBump.payload, delivery.payload, "TestBump"), { x: 2, z: -1 });

    // To an Entity this client owns: delivered at once, nothing sent.
    const before = rig.server.receivedOf("EntityMessage").length;
    a.sendEntityMessage(netId, TestBump, { x: 0.5, z: 0 });
    assertEquals(deliveries.length, 2);
    assertEquals(deliveries[1][0], "a");
    assertEquals(deliveries[1][1].fromPlayerId, a.room!.playerId);
    assertEquals(rig.server.receivedOf("EntityMessage").length, before);

    // A dropping handler on the server: nothing arrives.
    rig.server.authority.onEntityMessage = () => "drop";
    b.sendEntityMessage(netId, TestBump, { x: 1, z: 1 });
    await rig.clock.advance(0);
    assertEquals(deliveries.length, 2);
  } finally {
    a.close();
    b.close();
  }
});

Deno.test("the Level flow goes loading, waiting, idle and updates the Room", async () => {
  const rig = createFakeRealtimeRig();
  const [a, b] = await pair(rig);
  try {
    const room = rig.server.room(a.room!.info.roomId)!;
    room.spawnPoint = AT;
    const changes: number[] = [];
    a.on("LevelChange", (change) => changes.push(change.changeId));
    const changeId = rig.server.authority.changeLevel(room, "level.next");
    await rig.clock.advance(0);
    assertEquals(changes, [changeId]);
    assertEquals(a.levelFlow, { phase: "loading", changeId, level: "level.next" });
    assertEquals(a.room!.info.level, "level.next");

    a.sendLevelReady(changeId, "level.next");
    assertEquals(a.levelFlow.phase, "waiting");
    await rig.clock.advance(0);
    assertEquals(b.levelFlow.phase, "loading", "B has not answered yet");
    b.sendLevelReady(changeId, "level.next");
    await rig.clock.advance(0);
    for (const client of [a, b]) {
      assertEquals(client.levelFlow, { phase: "idle", changeId: 0, level: "" });
      assertEquals(client.room!.worldId, "level.next");
    }
  } finally {
    a.close();
    b.close();
  }
});
