import { assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import type { Correction, NetTransform, OwnedEntityState } from "../generated/protocol.g.ts";
import type { RealtimeClient } from "../realtime/realtime_types.ts";
import { createFakeRealtimeRig } from "./fake_realtime_rig.ts";

type Rig = ReturnType<typeof createFakeRealtimeRig>;

const AT = (x: number): NetTransform => ({ chunkX: 0, chunkZ: 0, x, y: 0, z: 0, rotation: 0 });

function state(netId: number, x: number): OwnedEntityState {
  return {
    netId,
    transform: AT(x),
    velocity: { x: 0, y: 0, z: 0 },
    teleport: false,
    level: null,
    prefab: null,
    components: [],
    removedComponents: [],
  };
}

async function joinedPair(rig: Rig): Promise<RealtimeClient[]> {
  const clients = [await rig.connected(), await rig.connected()];
  for (const client of clients) {
    const joining = client.quickJoin("level.tabletop");
    await rig.clock.advance(0);
    await joining;
  }
  return clients;
}

function update(client: RealtimeClient, ...entities: OwnedEntityState[]): void {
  client.send({
    type: "OwnedUpdate",
    data: { clientSeq: 1, playerId: client.room!.playerId, entities },
  });
}

Deno.test("the fake server drops updates for Entities the sender does not own", async () => {
  const rig = createFakeRealtimeRig();
  const [a, b] = await joinedPair(rig);
  update(a, state(a.room!.playerNetId, 100));
  update(b, state(a.room!.playerNetId, 9999)); // B claims A's Player Character
  await rig.clock.advance(0);
  const room = rig.server.room(a.room!.info.roomId)!;
  assertEquals(room.entities.get(a.room!.playerNetId)!.transform!.x, 100);
  assertEquals(room.rejected, [{
    playerId: b.room!.playerId,
    netId: a.room!.playerNetId,
    ownerPlayerId: a.room!.playerId,
  }]);
  a.close();
  b.close();
});

Deno.test("validate refuses an update with a Correction carrying the last accepted state", async () => {
  const rig = createFakeRealtimeRig({
    validate: (entity, next) =>
      Math.abs(next.transform.x - entity.transform!.x) > 10_000 ? "teleport" : null,
  });
  const [a, b] = await joinedPair(rig);
  const corrections: Correction[] = [];
  a.on("Correction", (correction) => corrections.push(correction));
  update(a, state(a.room!.playerNetId, 100)); // placement: never validated
  update(a, state(a.room!.playerNetId, 50_000));
  await rig.clock.advance(0);
  assertEquals(corrections.length, 1);
  assertEquals(corrections[0].reason, "teleport");
  assertEquals(corrections[0].transform.x, 100);
  rig.server.correct(a.room!.playerNetId, "speed", 4);
  await rig.clock.advance(0);
  assertEquals(corrections[1].clientSeq, 4);
  a.close();
  b.close();
});

Deno.test("a Player that misses the grace window is removed and despawned for the others", async () => {
  const rig = createFakeRealtimeRig({ resumeGraceMs: 2000 });
  const [a, b] = await joinedPair(rig);
  const netId = a.room!.playerNetId;
  update(a, state(netId, 100));
  await rig.clock.advance(0);
  rig.server.tick();
  await rig.clock.advance(0);
  const despawns: number[] = [];
  b.on("Snapshot", (snapshot) => despawns.push(...snapshot.despawns));
  a.close();
  await rig.clock.advance(2001);
  rig.server.tick();
  await rig.clock.advance(0);
  assertEquals(despawns, [netId]);
  assertEquals(rig.server.room(b.room!.info.roomId)!.members.length, 1);
  b.close();
});

Deno.test("the same Account joining the Room again replaces the older connection", async () => {
  const rig = createFakeRealtimeRig();
  const first = await rig.connected({ accessToken: () => "same-account" });
  const joining = first.quickJoin("level.tabletop");
  await rig.clock.advance(0);
  await joining;
  const second = await rig.connected({ accessToken: () => "same-account" });
  const logs = captureLogs();
  const again = second.quickJoin("level.tabletop");
  await rig.clock.advance(0);
  await again;
  logs.dispose();
  assertEquals(first.status, "closed");
  assertEquals(first.lastError?.details.reason, "replaced");
  assertEquals(second.room?.info.players, 1);
  second.close();
});
