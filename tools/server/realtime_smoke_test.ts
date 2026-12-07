/**
 * The realtime smoke step (QA-11, M09 contract §15.3) against an in-memory fake server socket:
 * the message order, the URL, the subprotocol and the failures it reports. The real binary is
 * exercised by the CI `aot` job through `deno task server:smoke`.
 *
 * @module
 */

import { assertEquals, assertRejects } from "@std/assert";
import {
  type ProtocolMessage,
  type RoomInfo,
} from "../../packages/net/src/generated/protocol.g.ts";
import { decodeMessage, encodeMessage } from "../../packages/net/src/generated/protocol_codec.g.ts";
import { realtimeUrl, runRealtimeSmoke, SMOKE_LEVEL, type SmokeSocket } from "./realtime_smoke.ts";

const ROOM: RoomInfo = {
  roomId: "rabcdefghijkl",
  joinCode: "ABCD",
  level: SMOKE_LEVEL,
  players: 1,
  maxPlayers: 8,
  isPrivate: false,
  openWorld: false,
};

/** A fake server socket: answers each client message with `respond`'s messages. */
class FakeSocket implements SmokeSocket {
  binaryType: "arraybuffer" | "blob" = "blob";
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  readonly sent: ProtocolMessage[] = [];
  closedWith: number | null = null;

  constructor(
    readonly url: string,
    readonly protocol: string,
    readonly respond: (message: ProtocolMessage) => ProtocolMessage[],
  ) {
    queueMicrotask(() => this.onopen?.({}));
  }

  send(data: Uint8Array): void {
    const message = decodeMessage(data);
    this.sent.push(message);
    for (const answer of this.respond(message)) {
      const bytes = encodeMessage(answer).slice();
      queueMicrotask(() => this.onmessage?.({ data: bytes.buffer }));
    }
  }

  close(code?: number): void {
    this.closedWith = code ?? 1005;
  }
}

function welcome(): ProtocolMessage {
  return {
    type: "Welcome",
    data: {
      connectionId: "c1",
      playerId: 3,
      accountId: "account",
      displayName: "Guest",
      mode: "rooms",
      protocolVersion: 1,
      engineVersion: "0.1.0",
      serverTimeMs: 1,
      tickRateHz: 20,
      chunkSizeMeters: 64,
      heartbeatMs: 5000,
      timeoutMs: 15000,
      resumeToken: "token",
      resumeGraceMs: 60000,
      resumed: false,
      room: null,
      playerNetId: 0,
      localPlayers: [],
      maxMessageBytes: 65536,
      maxComponentBytes: 4096,
    },
  };
}

function happyServer(message: ProtocolMessage): ProtocolMessage[] {
  switch (message.type) {
    case "Hello":
      return [{ type: "Pong", data: { clientTimeMs: 0, serverTimeMs: 0 } }, welcome()];
    case "QuickJoin":
      return [
        {
          type: "RoomJoined",
          data: {
            requestId: 1,
            room: ROOM,
            playerId: 3,
            playerNetId: 1,
            serverTick: 7,
            componentNames: [],
            spawn: null,
            worldId: "",
            hostPlayerId: 0,
            levelChangeId: 0,
            openWorld: null,
          },
        },
        {
          type: "Snapshot",
          data: {
            serverTick: 7,
            serverTimeMs: 2,
            full: true,
            players: 1,
            componentNames: [],
            spawns: [],
            updates: [],
            despawns: [],
          },
        },
      ];
    default:
      return [];
  }
}

Deno.test("realtimeUrl maps http to ws and https to wss at /ws", () => {
  assertEquals(realtimeUrl("http://127.0.0.1:5080"), "ws://127.0.0.1:5080/ws");
  assertEquals(realtimeUrl("https://game.example"), "wss://game.example/ws");
});

Deno.test("runRealtimeSmoke sends Hello then QuickJoin and reports the Room and the first Snapshot", async () => {
  let socket: FakeSocket | null = null;
  const result = await runRealtimeSmoke("http://127.0.0.1:5080", "tae1.token", (url, protocol) => {
    socket = new FakeSocket(url, protocol, happyServer);
    return socket;
  });

  const fake = socket as FakeSocket | null;
  assertEquals(result, { playerId: 3, roomId: ROOM.roomId, playerNetId: 1, snapshotTick: 7 });
  assertEquals(fake?.url, "ws://127.0.0.1:5080/ws");
  assertEquals(fake?.protocol, "toyart-msgpack");
  assertEquals(fake?.binaryType, "arraybuffer");
  assertEquals(fake?.sent.map((message) => message.type), ["Hello", "QuickJoin"]);
  const hello = fake?.sent[0];
  assertEquals(hello?.type === "Hello" ? hello.data.accessToken : null, "tae1.token");
  const join = fake?.sent[1];
  assertEquals(join?.type === "QuickJoin" ? join.data.level : null, SMOKE_LEVEL);
  assertEquals(fake?.closedWith, 1000);
});

Deno.test("runRealtimeSmoke rejects with the code of a Refused", async () => {
  await assertRejects(
    () =>
      runRealtimeSmoke(
        "http://127.0.0.1:1",
        "",
        (url, protocol) =>
          new FakeSocket(url, protocol, () => [{
            type: "Refused",
            data: {
              reason: "unauthorized",
              code: "TAE8903",
              serverProtocolVersion: 1,
              message: "no token",
              serverEngineVersion: null,
            },
          }]),
      ),
    Error,
    "TAE8903",
  );
});

Deno.test("runRealtimeSmoke rejects when no Snapshot arrives in time", async () => {
  await assertRejects(
    () =>
      runRealtimeSmoke(
        "http://127.0.0.1:1",
        "tae1.token",
        (url, protocol) =>
          new FakeSocket(url, protocol, (message) =>
            happyServer(message).filter((answer) =>
              answer.type !== "Snapshot"
            )),
        50,
      ),
    Error,
    "no Snapshot within 50 ms",
  );
});

Deno.test("runRealtimeSmoke rejects when the server closes early", async () => {
  await assertRejects(
    () =>
      runRealtimeSmoke("http://127.0.0.1:1", "tae1.token", (url, protocol) => {
        const socket = new FakeSocket(url, protocol, () => []);
        setTimeout(() => socket.onclose?.({ code: 1008, reason: "policy" }), 10);
        return socket;
      }),
    Error,
    "closed the realtime connection (1008 policy)",
  );
});
