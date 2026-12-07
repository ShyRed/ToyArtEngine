/**
 * M17 §4.4 and §5: the engine version refusal (TAE8123) and Server Notices on the realtime client.
 */

import { assertEquals } from "@std/assert";
import { captureLogs, type ToyArtError } from "@toyart/core";
import { PROTOCOL_VERSION, type ServerNotice } from "../generated/protocol.g.ts";
import { createFakeRealtimeRig } from "../testing/fake_realtime_rig.ts";

/** Runs `connect()` to its end with the logs captured; resolves with the rejection or null. */
async function connectOutcome(
  rig: ReturnType<typeof createFakeRealtimeRig>,
  realtime: ReturnType<ReturnType<typeof createFakeRealtimeRig>["client"]>,
): Promise<ToyArtError | null> {
  const logs = captureLogs();
  try {
    const connecting = realtime.connect().then(() => null, (error: ToyArtError) => error);
    await rig.clock.advance(0);
    return await connecting;
  } finally {
    logs.dispose();
  }
}

Deno.test("Refused versionMismatch with TAE8978 closes with TAE8123 and both engine versions", async () => {
  const rig = createFakeRealtimeRig({ engineVersion: "0.2.0" });
  const realtime = rig.client({ engineVersion: "0.1.0" });
  const error = await connectOutcome(rig, realtime);
  assertEquals(error?.code, "TAE8123");
  assertEquals(error?.details.clientEngineVersion, "0.1.0");
  assertEquals(error?.details.serverEngineVersion, "0.2.0");
  assertEquals(realtime.status, "closed");
  assertEquals(realtime.lastError?.code, "TAE8123");
  assertEquals(realtime.welcome, null);
  await rig.clock.advance(120_000);
  assertEquals(rig.server.sockets.length, 1, "no reconnect");
});

Deno.test("a protocol mismatch wins over the engine version and keeps TAE8102", async () => {
  const rig = createFakeRealtimeRig({
    protocolVersion: PROTOCOL_VERSION + 1,
    engineVersion: "0.2.0",
  });
  const realtime = rig.client({ engineVersion: "0.1.0" });
  const error = await connectOutcome(rig, realtime);
  assertEquals(error?.code, "TAE8102");
  assertEquals(realtime.status, "closed");
});

Deno.test("an equal engine version, one with +build metadata or none at all is welcomed", async () => {
  for (const engineVersion of ["0.2.0", "0.2.0+abc123", ""]) {
    const rig = createFakeRealtimeRig({ engineVersion: "0.2.0" });
    const realtime = await rig.connected({ engineVersion });
    assertEquals(realtime.status, "connected", engineVersion);
    assertEquals(realtime.welcome?.serverEngineVersion, "0.2.0");
    realtime.close();
  }
});

Deno.test('a ServerNotice decodes and reaches on("ServerNotice") handlers', async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected();
  const notices: ServerNotice[] = [];
  const stop = realtime.on("ServerNotice", (notice) => notices.push(notice));
  const playerId = realtime.welcome!.playerId;
  rig.server.send(playerId, { type: "ServerNotice", data: { text: "Restart in 5 minutes" } });
  await rig.clock.advance(0);
  assertEquals(notices, [{ text: "Restart in 5 minutes" }]);
  stop();
  rig.server.send(playerId, { type: "ServerNotice", data: { text: "again" } });
  await rig.clock.advance(0);
  assertEquals(notices.length, 1, "unsubscribed");
  realtime.close();
});

Deno.test("a ServerNotice over the JSON debug encoding decodes too", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected({ encoding: "json" });
  const notices: string[] = [];
  realtime.on("ServerNotice", (notice) => notices.push(notice.text));
  rig.server.send(realtime.welcome!.playerId, {
    type: "ServerNotice",
    data: { text: "Hallo · ünïcödé" },
  });
  await rig.clock.advance(0);
  assertEquals(notices, ["Hallo · ünïcödé"]);
  realtime.close();
});
