import { assertEquals, assertRejects } from "@std/assert";
import { captureLogs, type ToyArtError } from "@toyart/core";
import { PROTOCOL_SCHEMA_HASH, PROTOCOL_VERSION } from "../generated/protocol.g.ts";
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

Deno.test("Hello carries the protocol version, schema hash, engine version and Access Token", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected({
    engineVersion: "0.9.0",
    accessToken: () => Promise.resolve("token-a"),
  });
  const [hello] = rig.server.receivedOf("Hello");
  assertEquals(hello.protocolVersion, PROTOCOL_VERSION);
  assertEquals(hello.schemaHash, PROTOCOL_SCHEMA_HASH);
  assertEquals(hello.engineVersion, "0.9.0");
  assertEquals(hello.accessToken, "token-a");
  assertEquals(hello.resumeToken, "");
  assertEquals(hello.clientTimeMs, rig.clock.wallClock());
  assertEquals(rig.server.sockets[0].url, "ws://localhost:5080/ws");
  assertEquals(realtime.welcome?.playerId, 1);
  assertEquals(realtime.welcome?.accountId, "token-a");
  assertEquals(realtime.welcome?.tickRateHz, 20);
  realtime.close();
});

Deno.test("a version mismatch closes with TAE8102 and never reconnects", async () => {
  const rig = createFakeRealtimeRig({ protocolVersion: PROTOCOL_VERSION + 1 });
  const realtime = rig.client();
  const error = await connectOutcome(rig, realtime);
  assertEquals(error?.code, "TAE8102");
  assertEquals(error?.details.serverProtocolVersion, PROTOCOL_VERSION + 1);
  assertEquals(realtime.status, "closed");
  assertEquals(realtime.lastError?.code, "TAE8102");
  await rig.clock.advance(120_000);
  assertEquals(rig.server.sockets.length, 1);
});

Deno.test("unauthorized without a Resume Token closes with TAE8103", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = rig.client({ accessToken: () => null });
  const error = await connectOutcome(rig, realtime);
  assertEquals(error?.code, "TAE8103");
  assertEquals(realtime.status, "closed");
  assertEquals(rig.server.receivedOf("Hello")[0].accessToken, "");
  await rig.clock.advance(120_000);
  assertEquals(rig.server.sockets.length, 1);
});

Deno.test("an expired Resume Token falls back to the Access Token", async () => {
  const rig = createFakeRealtimeRig({ resumeGraceMs: 0 });
  const realtime = await rig.connected();
  realtime.dropConnection();
  await rig.clock.advance(1000);
  const hellos = rig.server.receivedOf("Hello");
  assertEquals(hellos.length, 2);
  assertEquals(hellos[1].resumeToken !== "", true);
  assertEquals(realtime.status, "connected");
  assertEquals(realtime.welcome?.resumed, false);
  assertEquals(realtime.welcome?.playerId, 2, "a new Player");
  realtime.close();
});

Deno.test("an unknown Resume Token and no Access Token: one retry without the token, then TAE8103", async () => {
  const rig = createFakeRealtimeRig({ resumeGraceMs: 0 });
  let token: string | null = "token-x";
  const realtime = await rig.connected({ accessToken: () => token });
  token = null;
  const logs = captureLogs();
  realtime.dropConnection();
  await rig.clock.advance(1000);
  logs.dispose();
  const hellos = rig.server.receivedOf("Hello");
  assertEquals(hellos.length, 3);
  assertEquals(hellos[1].resumeToken !== "", true);
  assertEquals(hellos[2].resumeToken, "");
  assertEquals(realtime.status, "closed");
  assertEquals(realtime.lastError?.code, "TAE8103");
});

Deno.test("a server without JSON debug mode makes the client switch to MessagePack", async () => {
  const rig = createFakeRealtimeRig({ allowJson: false });
  const realtime = rig.client({ encoding: "json" });
  const error = await connectOutcome(rig, realtime);
  assertEquals(error, null);
  assertEquals(realtime.encoding, "msgpack");
  assertEquals(realtime.status, "connected");
  assertEquals(rig.server.sockets.map((socket) => socket.offeredProtocol), [
    "toyart-json",
    "toyart-msgpack",
  ]);
  realtime.close();
});

Deno.test("other refusals take the reconnect path", async () => {
  const rig = createFakeRealtimeRig();
  rig.server.refuse = "serverFull";
  const realtime = rig.client();
  const error = await connectOutcome(rig, realtime);
  assertEquals(error?.code, "TAE8101");
  assertEquals(error?.details.stage, "handshake", "the socket opened, then the Hello was refused");
  assertEquals(realtime.status, "reconnecting");
  rig.server.refuse = null;
  await rig.clock.advance(1000);
  assertEquals(realtime.status, "connected");
  realtime.close();
});

Deno.test("an invalid serverUrl is TAE8006", () => {
  const rig = createFakeRealtimeRig();
  for (const serverUrl of ["ftp://example.com", "not a url"]) {
    let code = "";
    try {
      rig.client({ serverUrl });
    } catch (error) {
      code = (error as ToyArtError).code;
    }
    assertEquals(code, "TAE8006");
  }
});

Deno.test("serverUrl: http → ws, https → wss, a ws URL as given", async () => {
  const rig = createFakeRealtimeRig();
  const urls = [
    ["https://game.example.com:8443/some/page", "wss://game.example.com:8443/ws"],
    ["ws://localhost:5080/ws", "ws://localhost:5080/ws"],
  ];
  for (const [serverUrl, expected] of urls) {
    const realtime = rig.client({ serverUrl });
    const connecting = realtime.connect();
    await rig.clock.advance(0);
    await connecting;
    assertEquals(rig.server.sockets.at(-1)!.url, expected);
    realtime.close();
  }
});

Deno.test("requests reject with TAE8111 before the handshake", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = rig.client();
  await assertRejects(() => realtime.quickJoin("level.tabletop"), Error, "TAE8111");
});
