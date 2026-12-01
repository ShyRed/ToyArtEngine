import { assert, assertEquals } from "@std/assert";
import type { Snapshot } from "../generated/protocol.g.ts";
import { createFakeRealtimeRig } from "../testing/fake_realtime_rig.ts";

const PLACED = { chunkX: 0, chunkZ: 0, x: 1500, y: 0, z: 2500, rotation: 3_758_621_184 };

Deno.test("a headless client connects, quick joins a Room and receives Snapshots", async () => {
  const { clock, server, client } = createFakeRealtimeRig();
  const realtime = client();
  const snapshots: Snapshot[] = [];
  realtime.on("Snapshot", (snapshot) => snapshots.push(snapshot));

  const welcome = realtime.connect();
  await clock.advance(0);
  assertEquals((await welcome).playerId, 1);
  assertEquals(realtime.status, "connected");

  const joining = realtime.quickJoin("level.tabletop");
  await clock.advance(0);
  const joined = await joining;
  assertEquals(joined.info.level, "level.tabletop");
  assertEquals(realtime.room, joined);

  for (let tick = 0; tick < 3; tick++) {
    server.tick();
    await clock.advance(50);
  }
  assert(snapshots.length >= 3, `only ${snapshots.length} Snapshots`);
  assertEquals(snapshots.map((s) => s.serverTick), [0, 1, 2]);
  assertEquals(snapshots[0].full, true);
  assertEquals(snapshots[1].full, false);
  assert(realtime.stats.snapshotsPerSecond > 0);
  realtime.close();
});

Deno.test("two headless clients see each other's Player Character once it is placed", async () => {
  const { clock, server, connected } = createFakeRealtimeRig();
  const a = await connected();
  const b = await connected();
  a.setDeclaredComponents(["characterState"]);
  const spawnsSeenByB: number[] = [];
  b.on("Snapshot", (snapshot) => spawnsSeenByB.push(...snapshot.spawns.map((s) => s.netId)));

  const roomA = a.quickJoin("level.tabletop");
  await clock.advance(0);
  const roomB = b.quickJoin("level.tabletop");
  await clock.advance(0);
  const [joinedA, joinedB] = await Promise.all([roomA, roomB]);
  assertEquals(joinedA.info.roomId, joinedB.info.roomId);
  assertEquals(a.components.idOf("characterState"), 1);
  assertEquals(b.components.nameOf(1), "characterState");

  a.send({
    type: "OwnedUpdate",
    data: {
      clientSeq: 1,
      playerId: joinedA.playerId,
      entities: [{
        netId: joinedA.playerNetId,
        transform: PLACED,
        velocity: { x: 0, y: 0, z: 0 },
        teleport: false,
        level: "level.tabletop",
        prefab: null,
        components: [{ componentId: 1, data: new Uint8Array([0x80]) }],
        removedComponents: [],
      }],
    },
  });
  await clock.advance(0);
  server.tick();
  await clock.advance(50);
  assertEquals(spawnsSeenByB, [joinedA.playerNetId]);
  a.close();
  b.close();
});
