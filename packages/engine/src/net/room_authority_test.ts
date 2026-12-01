/**
 * M10 contract §13.1, §13.2, §11.2 online: a headless Game with the fake Game server and the fake
 * realtime server. `game.actions` calls Game Actions and counts them as pending, localizes Game
 * errors; `game.room.inventory` follows `InventoryChanged`; `saveNow` and `changeLevel` call the
 * built-in actions; a server Level change loads the new Level, answers `LevelReady`, shows the
 * flow as loading/waiting and returns to idle at `LevelStart`; a change to a Level the Game does
 * not have is TAE8117 and leaves the Room; ownership needs a replicated Entity.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { captureLogs, isToyArtError } from "@toyart/core";
import {
  ChangeLevel,
  decodePayload,
  encodePayload,
  GameActionError,
  InventoryChanged,
  SaveNow,
} from "@toyart/net";
import { defineLevel } from "@toyart/world";
import { createFakeServer } from "../../../net/src/testing/fake_server.ts";
import {
  createFakeRealtimeServer,
  type FakeRealtimeServer,
} from "../../../net/src/testing/fake_realtime_server.ts";
import { TestBump } from "../../../net/src/testing/fake_game_protocol.ts";
import { createGame } from "../create_game.ts";
import type { HeadlessGame } from "../game.ts";
import { platformerPlayer } from "../testing/test_levels.ts";

/** A code Level with a Player Character, ground and nothing else. */
function roomLevel(name: string) {
  return defineLevel({
    name,
    entities: [
      {
        transform: { position: { x: 0, y: -0.5, z: 0 } },
        collider: { shape: { kind: "box", size: { x: 20, y: 1, z: 20 } } },
      },
      platformerPlayer(),
    ],
  });
}

const FIRST = roomLevel("authorityFirst");
const SECOND = roomLevel("authoritySecond");

function withHealth(fetchFn: typeof fetch): typeof fetch {
  return (input, init) =>
    new URL(String(input)).pathname === "/healthz"
      ? Promise.resolve(Response.json({ status: "ok" }))
      : fetchFn(input, init);
}

async function until(condition: () => boolean, limit = 400): Promise<void> {
  for (let turn = 0; turn < limit && !condition(); turn++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert(condition(), "the condition never held");
}

/** A started headless Game in a fake Room. */
async function joinedGame(): Promise<{ game: HeadlessGame; realtime: FakeRealtimeServer }> {
  const http = createFakeServer();
  const realtime = createFakeRealtimeServer();
  const game = createGame({
    headless: true,
    serverUrl: http.url,
    account: { enabled: true },
    net: { fetch: withHealth(http.fetch), webSocket: realtime.webSocket },
    multiplayer: { mode: "auto" },
    levels: { authorityFirst: FIRST, authoritySecond: SECOND },
    level: FIRST,
  });
  await game.start();
  await until(() => game.room.info !== null);
  return { game, realtime };
}

Deno.test("game.actions calls a Game Action, counts it as pending and localizes its errors", async () => {
  const { game, realtime } = await joinedGame();
  try {
    const counts: number[] = [];
    game.actions.onChange((actions) => counts.push(actions.pending));
    realtime.authority.onGameAction = (_player, action) =>
      action.actionTag === SaveNow.tag
        ? { ok: true, payload: encodePayload(SaveNow.result, { savedAtMs: 42 }) }
        : {
          ok: false,
          error: {
            code: "TAE8932",
            key: "engine.errors.levelChangeRefused",
            params: [{ name: "reason", value: "notHost" }, { name: "level", value: "x" }],
          },
        };
    assertEquals(await game.actions.call(SaveNow, {}), { savedAtMs: 42 });
    assertEquals(counts, [1, 0]);
    await game.room.saveNow();
    const error = await assertRejects(() => game.room.changeLevel("authority-second"));
    assert(error instanceof GameActionError);
    assertEquals(error.gameError.params.reason, "notHost");
    assertEquals(game.actions.localize(error), "Only the host can change the Level.");
    const requests = realtime.receivedOf("GameAction").map((action) => action.actionTag);
    assertEquals(requests, [SaveNow.tag, SaveNow.tag, ChangeLevel.tag]);
    const change = realtime.receivedOf("GameAction")[2];
    assertEquals(decodePayload(ChangeLevel.request, change.payload, "ChangeLevel"), {
      level: "authority-second",
      reason: "change",
    });
    assertEquals(game.actions.pending, 0);
  } finally {
    game.stop();
  }
});

Deno.test("game.room.inventory follows InventoryChanged and empties on leaving", async () => {
  const { game, realtime } = await joinedGame();
  try {
    const revisions: number[] = [];
    game.room.inventory.onChange((view) => revisions.push(view.revision));
    realtime.send(game.room.playerId!, {
      type: "GameEvent",
      data: {
        serverTick: 1,
        eventTag: InventoryChanged.tag,
        payload: encodePayload(InventoryChanged.payload, {
          revision: 3,
          slots: [{ itemId: "marble", count: 2 }, { itemId: "", count: 0 }, {
            itemId: "marble",
            count: 5,
          }],
        }),
      },
    });
    await until(() => game.room.inventory.revision === 3);
    assertEquals(game.room.inventory.count("marble"), 7);
    assertEquals(game.automation.room.inventory()[0], { itemId: "marble", count: 2 });
    await game.room.leave();
    assertEquals(game.room.inventory.slots.length, 0);
    assertEquals(revisions, [3, 0]);
  } finally {
    game.stop();
  }
});

Deno.test("a server Level change loads the Level, answers LevelReady and ends at LevelStart", async () => {
  const { game, realtime } = await joinedGame();
  try {
    const room = realtime.rooms[0];
    assertEquals(game.room.levelFlow, { phase: "idle", changeId: 0 });
    const changeId = realtime.authority.changeLevel(room, "authority-second");
    await until(() => game.room.levelFlow.phase !== "idle");
    assertEquals(game.room.levelFlow.changeId, changeId);
    // The fade runs on Ticks; LevelReady follows once the Level is live.
    for (let i = 0; i < 200 && realtime.receivedOf("LevelReady").length === 0; i++) {
      await game.stepAsync(1);
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    assertEquals(game.world.resource("level").current, "authoritySecond");
    assertEquals(realtime.receivedOf("LevelReady"), [{ changeId, level: "authority-second" }]);
    await until(() => game.room.levelFlow.phase === "idle");
    assertEquals(game.room.info?.level, "authority-second");
    assertEquals(game.automation.room.levelFlow(), { phase: "idle", changeId: 0 });
  } finally {
    game.stop();
  }
});

Deno.test("a server Level change to a Level the Game does not have is TAE8117 and leaves the Room", async () => {
  const logs = captureLogs();
  const { game, realtime } = await joinedGame();
  try {
    realtime.authority.changeLevel(realtime.rooms[0], "nowhere-level");
    await until(() => game.room.info === null);
    for (let i = 0; i < 5; i++) await game.stepAsync(1);
    assertEquals(logs.records.filter((record) => record.code === "TAE8117").length, 1);
    assertEquals(realtime.receivedOf("LevelReady"), []);
    assertEquals(game.room.levelFlow, { phase: "idle", changeId: 0 });
    assertEquals(game.world.resource("level").current, "authorityFirst");
  } finally {
    game.stop();
    logs.dispose();
  }
});

Deno.test("game.room.onEntityMessage registered before start() runs for a delivery to an owned Entity", async () => {
  const http = createFakeServer();
  const realtime = createFakeRealtimeServer();
  const game = createGame({
    headless: true,
    serverUrl: http.url,
    account: { enabled: true },
    net: { fetch: withHealth(http.fetch), webSocket: realtime.webSocket },
    multiplayer: { mode: "auto" },
    level: FIRST,
  });
  const received: { x: number; from: number }[] = [];
  game.room.onEntityMessage(TestBump, (_world, _entity, payload, from) => {
    received.push({ x: payload.x, from });
  });
  try {
    await game.start();
    await until(() => game.room.info !== null);
    const playerNetId = game.room.realtime!.room!.playerNetId;
    realtime.send(game.room.playerId!, {
      type: "EntityMessageDelivery",
      data: {
        serverTick: 1,
        fromPlayerId: 9,
        netId: playerNetId,
        messageTag: TestBump.tag,
        payload: encodePayload(TestBump.payload, { x: 2, z: 0 }),
      },
    });
    for (let i = 0; i < 50 && received.length === 0; i++) {
      game.step(1);
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    assertEquals(received, [{ x: 2, from: 9 }]);
  } finally {
    game.stop();
  }
});

Deno.test("ownership and Entity messages need a replicated Entity; invite links need a page", async () => {
  const { game } = await joinedGame();
  try {
    const plain = game.world.spawn({ transform: {} }).id;
    const error = await assertRejects(() => game.room.requestOwnership(plain));
    assert(isToyArtError(error, "TAE8111"), String(error));
    assertEquals(game.room.inviteLink(), null, "headless Games have no page location");
    assertEquals(game.room.worldId, "authority-first");
    assertEquals(game.room.isHost, game.room.hostPlayerId === game.room.playerId);
    assertEquals(game.room.hostPlayerId, game.room.realtime?.room?.hostPlayerId);
  } finally {
    game.stop();
  }
});
