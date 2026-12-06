/**
 * M10 contract §11.2, §13.6 with the fake client and a stand-in World: a `LevelChange` loads the
 * Level and answers `LevelReady`; the same change resent after a resumed connection is answered
 * without a second Level request (a reload would wipe the spawn and `EditOps{full}` that follow);
 * a resend while the load runs waits for it; a Level the Game cannot resolve or load is TAE8117
 * and leaves the Room without `LevelReady`.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { captureLogs, type World } from "@toyart/core";
import type { LevelChange, Welcome } from "@toyart/net";
import type { LevelSource } from "@toyart/world";
import {
  FAKE_ROOM_INFO,
  FAKE_WELCOME,
  FakeRealtimeClient,
} from "../../../net/src/replication/testing_fake_client.ts";
import { installRoomLevelFlow } from "./room_level_flow.ts";

/** A stand-in for the World's `level` resource: each request waits until the test finishes it. */
function levelStandIn(initial: string) {
  const requests: string[] = [];
  let current = initial;
  let finish: (failure?: Error) => void = () => {};
  const control = {
    ready: Promise.resolve(),
    request(source: LevelSource) {
      requests.push(String(source));
      control.ready = new Promise<void>((resolve, reject) => {
        finish = (failure) => {
          if (failure !== undefined) return reject(failure);
          current = String(source);
          resolve();
        };
      });
    },
  };
  const world = { resource: () => control } as unknown as World;
  return {
    world,
    requests,
    current: () => current,
    /** Ends the running load (with `failure`: rejects it); lets the flow continue. */
    async finish(failure?: Error) {
      finish(failure);
      for (let i = 0; i < 5; i++) await Promise.resolve();
    },
  };
}

function setUp(known: readonly string[] = ["level.first", "level.second"]) {
  const client = new FakeRealtimeClient();
  const level = levelStandIn("level.first");
  const leaves: number[] = [];
  const uninstall = installRoomLevelFlow({
    client,
    world: () => level.world,
    currentLevel: () => level.current(),
    resolveLevel: (key) => known.includes(key) ? key : null,
    notify: () => {},
    leaveRoom: () => {
      leaves.push(1);
      client.leaveRoomNow();
      return Promise.resolve();
    },
  });
  client.enterRoom(1, 1, { ...FAKE_ROOM_INFO, level: "level.first" });
  return { client, level, leaves, uninstall };
}

function change(changeId: number, level: string): LevelChange {
  return { changeId, level, reason: "change", readyTimeoutMs: 30_000 };
}

function resumedWelcome(): Welcome {
  return {
    ...FAKE_WELCOME,
    protocolVersion: 1,
    engineVersion: "0.0.0",
    serverTimeMs: 0,
    resumeToken: "resume-2",
    resumed: true,
    room: { ...FAKE_ROOM_INFO, level: "level.second" },
    playerNetId: 1,
    localPlayers: [],
  };
}

Deno.test("a LevelChange resent after a resume answers LevelReady again without a reload", async () => {
  const { client, level, uninstall } = setUp();
  try {
    client.deliver("LevelChange", change(1, "level.second"));
    await level.finish();
    assertEquals(client.sentOf("LevelReady"), [{ changeId: 1, level: "level.second" }]);
    assertEquals(client.levelFlow.phase, "waiting");

    client.deliver("Welcome", resumedWelcome());
    client.deliver("LevelChange", change(1, "level.second")); // Room.ApplyResume resends it
    assertEquals(level.requests, ["level.second"], "no second Level request");
    assertEquals(client.sentOf("LevelReady").length, 2, "LevelReady again");
    assertEquals(client.levelFlow, { phase: "waiting", changeId: 1, level: "level.second" });

    client.deliver("LevelStart", {
      changeId: 1,
      level: "level.second",
      worldId: "level.second",
      spawn: null,
      serverTick: 4,
    });
    assertEquals(client.levelFlow.phase, "idle");
    assertEquals(level.requests, ["level.second"]);
  } finally {
    uninstall();
  }
});

Deno.test("a LevelChange resent while its load runs waits for that load", async () => {
  const { client, level, uninstall } = setUp();
  try {
    client.deliver("LevelChange", change(1, "level.second"));
    client.deliver("LevelChange", change(1, "level.second"));
    assertEquals(level.requests, ["level.second"]);
    await level.finish();
    assertEquals(client.sentOf("LevelReady"), [{ changeId: 1, level: "level.second" }]);
  } finally {
    uninstall();
  }
});

Deno.test("a newer change to the loaded Level still loads it again", async () => {
  const { client, level, uninstall } = setUp();
  try {
    client.deliver("LevelChange", change(1, "level.second"));
    await level.finish();
    client.deliver("LevelChange", change(2, "level.second")); // a restart of the same Level
    assertEquals(level.requests, ["level.second", "level.second"]);
    await level.finish();
    assertEquals(client.sentOf("LevelReady").map((ready) => ready.changeId), [1, 2]);
  } finally {
    uninstall();
  }
});

Deno.test("a Level the Game does not have is TAE8117 and leaves the Room without LevelReady", () => {
  const logs = captureLogs();
  const { client, level, leaves, uninstall } = setUp();
  try {
    client.deliver("LevelChange", change(1, "level.unknown"));
    assertEquals(logs.records.filter((record) => record.code === "TAE8117").length, 1);
    assertEquals(level.requests, []);
    assertEquals(client.sentOf("LevelReady"), []);
    assertEquals(leaves.length, 1);
    assertEquals(client.levelFlow.phase, "idle");
  } finally {
    uninstall();
    logs.dispose();
  }
});

Deno.test("a Level whose load fails is TAE8117 and leaves the Room without LevelReady", async () => {
  const logs = captureLogs();
  const { client, level, leaves, uninstall } = setUp();
  try {
    client.deliver("LevelChange", change(1, "level.second"));
    await level.finish(new Error("the Level document is broken"));
    assertEquals(logs.records.filter((record) => record.code === "TAE8117").length, 1);
    assertEquals(client.sentOf("LevelReady"), []);
    assertEquals(leaves.length, 1);
    assertEquals(client.levelFlow.phase, "idle");
  } finally {
    uninstall();
    logs.dispose();
  }
});
