/**
 * M10 contract §8.1, §12.2: `callAction` over the real client and the fake server: a result
 * resolves by `requestId`, `ok: false` rejects with `GameActionError` (TAE8112), no answer with
 * TAE8113 after `timeoutMs`, a lost connection like other requests (TAE8104 `connectionLost`), an
 * undecodable result with TAE8114, and nothing is sent when not connected (TAE8111). Game events
 * reach `onEvent` handlers of their tag; unregistered tags are ignored.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { GameActionError } from "../game/game_errors.ts";
import { SaveNow } from "../generated/protocol.g.ts";
import { encodePayload } from "../game/descriptors.ts";
import { collectResultBytes, TestCollect, TestScored } from "../testing/fake_game_protocol.ts";
import { createFakeRealtimeRig } from "../testing/fake_realtime_rig.ts";
import { DEFAULT_GAME_ACTION_TIMEOUT_MS } from "./realtime_gameplay.ts";
import { createRealtimeClient } from "./realtime_client.ts";

async function joined(rig: ReturnType<typeof createFakeRealtimeRig>) {
  const client = await rig.connected();
  const joining = client.quickJoin("level.yard");
  await rig.clock.advance(0);
  await joining;
  return client;
}

Deno.test("callAction resolves with the decoded result of its requestId", async () => {
  const rig = createFakeRealtimeRig();
  rig.server.authority.onGameAction = (_player, action) =>
    action.actionTag === TestCollect.tag ? { ok: true, payload: collectResultBytes(3) } : null;
  const client = await joined(rig);
  try {
    const call = client.callAction(TestCollect, { stableId: "marble-1" });
    assertEquals(client.pendingActions, 1);
    await rig.clock.advance(0);
    assertEquals(await call, { count: 3 });
    assertEquals(client.pendingActions, 0);
    const sent = rig.server.receivedOf("GameAction");
    assertEquals(sent.length, 1);
    assertEquals(sent[0].actionTag, 10001);
    // The request id comes from the client's one counter (the quick join used 1).
    assertEquals(sent[0].requestId, 2);
  } finally {
    client.close();
  }
});

Deno.test("ok: false rejects with GameActionError (TAE8112) carrying code, key and params", async () => {
  const rig = createFakeRealtimeRig();
  rig.server.authority.onGameAction = () => ({
    ok: false,
    error: {
      code: "TOY1001",
      key: "game.errors.notInReach",
      params: [{ name: "distance", value: "3.5" }],
    },
  });
  const client = await joined(rig);
  try {
    const call = client.callAction(TestCollect, { stableId: "marble-1" });
    const failed = assertRejects(() => call, GameActionError);
    await rig.clock.advance(0);
    const error = await failed;
    assertEquals(error.code, "TAE8112");
    assertEquals(error.action, "TestCollect");
    assertEquals(error.gameError, {
      code: "TOY1001",
      key: "game.errors.notInReach",
      params: { distance: "3.5" },
    });
  } finally {
    client.close();
  }
});

Deno.test("no result within timeoutMs rejects with TAE8113; a late result is ignored", async () => {
  const rig = createFakeRealtimeRig();
  rig.server.authority.onGameAction = () => null; // never answers
  const client = await joined(rig);
  try {
    const call = client.callAction(TestCollect, { stableId: "marble-1" }, { timeoutMs: 500 });
    const failed = assertRejects(() => call);
    await rig.clock.advance(499);
    assertEquals(client.pendingActions, 1);
    await rig.clock.advance(1);
    const error = await failed;
    assert(isToyArtError(error, "TAE8113"));
    assertEquals(client.pendingActions, 0);
    const late = rig.server.receivedOf("GameAction")[0];
    rig.server.send(client.room!.playerId, {
      type: "GameActionResult",
      data: {
        requestId: late.requestId,
        actionTag: late.actionTag,
        ok: true,
        payload: collectResultBytes(1),
        error: null,
      },
    });
    await rig.clock.advance(0);
    assertEquals(client.pendingActions, 0);
    // The default timeout is 15 s.
    assertEquals(DEFAULT_GAME_ACTION_TIMEOUT_MS, 15_000);
    const slow = client.callAction(SaveNow, {});
    const slowFailed = assertRejects(() => slow);
    await rig.clock.advance(15_000);
    assert(isToyArtError(await slowFailed, "TAE8113"));
  } finally {
    client.close();
  }
});

Deno.test("a lost connection rejects pending actions with TAE8104 connectionLost", async () => {
  const rig = createFakeRealtimeRig();
  rig.server.authority.onGameAction = () => null;
  const client = await joined(rig);
  try {
    const call = client.callAction(TestCollect, { stableId: "marble-1" });
    const failed = assertRejects(() => call);
    client.dropConnection();
    const error = await failed;
    assert(isToyArtError(error, "TAE8104"));
    assertEquals((error.details as { reason: string }).reason, "connectionLost");
    assertEquals(client.pendingActions, 0);
  } finally {
    client.close();
  }
});

Deno.test("a result that does not decode rejects with TAE8114; an invalid request is not sent", async () => {
  const rig = createFakeRealtimeRig();
  rig.server.authority.onGameAction = () => ({ ok: true, payload: Uint8Array.of(0x90) });
  const client = await joined(rig);
  try {
    const call = client.callAction(TestCollect, { stableId: "marble-1" });
    const failed = assertRejects(() => call);
    await rig.clock.advance(0);
    assert(isToyArtError(await failed, "TAE8114"));
    const invalid = await assertRejects(() =>
      client.callAction(TestCollect, { stableId: "x".repeat(200) })
    );
    assert(isToyArtError(invalid, "TAE8114"));
    assertEquals(rig.server.receivedOf("GameAction").length, 1);
  } finally {
    client.close();
  }
});

Deno.test("callAction without a connection rejects with TAE8111", async () => {
  const rig = createFakeRealtimeRig();
  const client = createRealtimeClient({
    serverUrl: "http://localhost:5080",
    accessToken: () => null,
    webSocket: rig.server.webSocket,
    timers: rig.clock.timers,
  });
  const error = await assertRejects(() => client.callAction(SaveNow, {}));
  assert(isToyArtError(error, "TAE8111"));
  assertEquals(client.pendingActions, 0);
});

Deno.test("Game events reach the handlers of their tag; other tags are ignored", async () => {
  const rig = createFakeRealtimeRig();
  const client = await joined(rig);
  try {
    const seen: [number, number][] = [];
    const off = client.onEvent(
      TestScored,
      (event, serverTick) => seen.push([event.total, serverTick]),
    );
    const playerId = client.room!.playerId;
    const send = (eventTag: number, total: number) =>
      rig.server.send(playerId, {
        type: "GameEvent",
        data: { serverTick: 42, eventTag, payload: encodePayload(TestScored.payload, { total }) },
      });
    send(TestScored.tag, 7);
    send(99999, 8); // no handler: ignored
    await rig.clock.advance(0);
    assertEquals(seen, [[7, 42]]);
    off();
    send(TestScored.tag, 9);
    await rig.clock.advance(0);
    assertEquals(seen, [[7, 42]]);
  } finally {
    client.close();
  }
});
