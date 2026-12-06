/**
 * M20 contract §11.5: `game.room.releaseOwnership(entity)` without options releases as the Local
 * Player that owns the Entity, so a guest seat's Entity is released with the guest's `playerId`
 * (slot 0 would be denied by the server); a denied release is logged at info.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { captureLogs, type EntityId, type World } from "@toyart/core";
import type { OwnershipOutcome, RealtimeClient } from "@toyart/net";
import { offlineGameActions } from "./game_actions.ts";
import { RealtimeRoomExtras } from "./room_authority.ts";

const PRIMARY = 3;
const GUEST = 5;
const CRATE = 20;

/** A client stub where guest seat 1 (Player `GUEST`) owns `CRATE`; it records each release. */
function stubClient(outcome: Partial<OwnershipOutcome> = {}) {
  const releases: { netId: number; player: number | undefined }[] = [];
  const slots = new Map([[PRIMARY, 0], [GUEST, 1]]);
  const client = {
    room: null,
    onEvent: () => () => {},
    on: () => () => {},
    ownerOf: (netId: number) => netId === CRATE ? GUEST : null,
    localPlayers: { slotOf: (playerId: number) => slots.get(playerId) ?? null },
    releaseOwnership: (netId: number, options?: { player?: number }) => {
      releases.push({ netId, player: options?.player });
      return Promise.resolve({
        granted: true,
        ownerPlayerId: 0,
        reason: "released",
        code: "",
        ...outcome,
      } as OwnershipOutcome);
    },
  } as unknown as RealtimeClient;
  return { client, releases };
}

/** A World stub holding one replicated crate. */
function crateWorld(): { world: World; crate: EntityId } {
  const crate = 1 as EntityId;
  const entity = { id: crate, netEntity: { netId: CRATE, owner: GUEST, prefab: "" } };
  const world = { get: (id: EntityId) => id === crate ? entity : undefined } as unknown as World;
  return { world, crate };
}

function extrasOf(client: RealtimeClient, world: World): RealtimeRoomExtras {
  return new RealtimeRoomExtras({
    client,
    online: () => true,
    world: () => world,
    actions: offlineGameActions(),
    location: () => null,
    onEntityMessage: () => () => {},
  });
}

Deno.test("releaseOwnership without options releases as the Local Player that owns the Entity", async () => {
  const { world, crate } = crateWorld();
  const { client, releases } = stubClient();
  const extras = extrasOf(client, world);

  await extras.releaseOwnership(crate);
  await extras.releaseOwnership(crate, { player: 0 });

  assertEquals(releases, [{ netId: CRATE, player: 1 }, { netId: CRATE, player: 0 }]);
  extras.dispose();
});

Deno.test("a denied release is logged at info and still resolves", async () => {
  const { world, crate } = crateWorld();
  const { client } = stubClient({ granted: false, reason: "denied", code: "TAE8930" });
  const extras = extrasOf(client, world);
  const logs = captureLogs();
  try {
    await extras.releaseOwnership(crate);
    const logged = logs.records.filter((record) =>
      (record.data as { code?: string } | undefined)?.code === "TAE8930"
    );
    assertEquals(logged.map((record) => record.level), ["info"]);
  } finally {
    logs.dispose();
    extras.dispose();
  }
});
