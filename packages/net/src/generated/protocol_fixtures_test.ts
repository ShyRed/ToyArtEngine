/**
 * QA-06 (M09 contract §3.4): every case of `schemas/fixtures/protocol/messages.json` encodes to
 * the same bytes in TS as in the fixture (which the C# tests check too), decodes back to its JSON
 * form, and round-trips through the JSON debug codec.
 */

import { assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { MessagePackWriter } from "../wire/msgpack_writer.ts";
import {
  messageDirection,
  MessageId,
  PROTOCOL_VERSION,
  type ProtocolMessage,
} from "./protocol.g.ts";
import {
  decodeMessage,
  decodeMessageJson,
  encodeMessage,
  encodeMessageJson,
} from "./protocol_codec.g.ts";

interface FixtureCase {
  readonly name: string;
  readonly id: number;
  readonly json: { readonly type: string; readonly data: unknown };
  readonly msgpack: string;
}

const fixtures = JSON.parse(
  await Deno.readTextFile(
    new URL("../../../../schemas/fixtures/protocol/messages.json", import.meta.url),
  ),
) as { protocolVersion: number; cases: FixtureCase[] };

function fromHex(hex: string): Uint8Array {
  return Uint8Array.from(hex.split(" "), (pair) => parseInt(pair, 16));
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(" ");
}

Deno.test("the fixtures are of this protocol version and cover every message twice", () => {
  assertEquals(fixtures.protocolVersion, PROTOCOL_VERSION);
  const names = Object.keys(MessageId);
  for (const name of names) {
    assertEquals(fixtures.cases.filter((c) => c.json.type === name).length, 2, name);
  }
});

for (const fixture of fixtures.cases) {
  Deno.test(`fixture ${fixture.name}: JSON → bytes, bytes → JSON, JSON round trip`, () => {
    const fromJson = decodeMessageJson(JSON.stringify(fixture.json));
    assertEquals(toHex(encodeMessage(fromJson)), fixture.msgpack);

    const decoded = decodeMessage(fromHex(fixture.msgpack));
    assertEquals(decoded.type, fixture.json.type);
    assertEquals(MessageId[decoded.type], fixture.id);
    assertEquals(JSON.parse(encodeMessageJson(decoded)), fixture.json);

    const again = decodeMessageJson(encodeMessageJson(decoded));
    assertEquals(again, decoded);
  });
}

Deno.test("encodeMessage reuses a supplied writer and returns a view of it", () => {
  const writer = new MessagePackWriter(16);
  const first = encodeMessage({ type: "Ping", data: { clientTimeMs: 1234, rttMs: 0 } }, writer);
  assertEquals(toHex(first), "92 01 92 cd 04 d2 00");
  const second = encodeMessage({ type: "Ping", data: { clientTimeMs: 5, rttMs: 9 } }, writer);
  assertEquals(toHex(second), "92 01 92 05 09");
  assertEquals(second.buffer, first.buffer);
});

Deno.test("decoders fill missing trailing fields with defaults and skip extra ones", () => {
  // Pong with only clientTimeMs: serverTimeMs defaults to 0.
  assertEquals(decodeMessage(fromHex("92 02 91 05")), {
    type: "Pong",
    data: { clientTimeMs: 5, serverTimeMs: 0 },
  });
  // Ping with two extra trailing elements (an int and a nested array).
  assertEquals(decodeMessage(fromHex("92 01 94 05 07 09 92 01 02")), {
    type: "Ping",
    data: { clientTimeMs: 5, rttMs: 7 },
  });
  // RoomRefused with no fields: the first enum member, "".
  assertEquals(decodeMessage(fromHex("92 0c 90")), {
    type: "RoomRefused",
    data: { requestId: 0, reason: "notFound", code: "" },
  });
});

function assertInvalid(run: () => unknown, path: string): void {
  const error = assertThrows(run);
  if (!isToyArtError(error, "TAE8107")) throw error;
  assertEquals((error.details as { path: string }).path, path);
}

Deno.test("a missing non-optional struct is TAE8107", () => {
  // Correction with netId, clientSeq, reason but no transform.
  assertInvalid(() => decodeMessage(fromHex("92 11 93 01 02 00")), "Correction.transform");
});

Deno.test("limits, enums and envelopes are enforced with the field path", () => {
  // Unknown message id.
  assertInvalid(() => decodeMessage(fromHex("92 cd 27 0f 90")), "");
  // Enum value out of range: RoomRefused.reason = 9.
  assertInvalid(() => decodeMessage(fromHex("92 0c 93 01 09 a0")), "RoomRefused.reason");
  // Integer below its minimum: Snapshot.despawns[1] = 0.
  assertInvalid(
    () => decodeMessage(fromHex("98 00 00 c2 00 90 90 90 92 01 00".replace(/^/, "92 0f "))),
    "Snapshot.despawns[1]",
  );
  // String over its limit when encoding.
  assertInvalid(
    () =>
      encodeMessage({
        type: "RoomRefused",
        data: { requestId: 1, reason: "full", code: "x".repeat(17) },
      }),
    "RoomRefused.code",
  );
  // Nested path through an array of structs.
  const bad: ProtocolMessage = {
    type: "OwnedUpdate",
    data: {
      clientSeq: 1,
      playerId: 1,
      entities: [{
        netId: 1,
        transform: { chunkX: 0, chunkZ: 0, x: 0, y: 0, z: 0, rotation: 0 },
        velocity: { x: 0, y: 0, z: 0 },
        teleport: false,
        level: null,
        prefab: null,
        components: [{ componentId: 5000, data: new Uint8Array(0) }],
        removedComponents: [],
      }],
    },
  };
  assertInvalid(() => encodeMessage(bad), "OwnedUpdate.entities[0].components[0].componentId");
  assertInvalid(() => encodeMessageJson(bad), "OwnedUpdate.entities[0].components[0].componentId");
  // Trailing bytes after the envelope.
  assertInvalid(() => decodeMessage(fromHex("92 01 91 05 00")), "");
});

Deno.test("decode limits: size and depth", () => {
  assertInvalid(() => decodeMessage(fromHex("92 01 91 05"), { maxBytes: 3 }), "");
  // Envelope (1) + fields (2) + extra nested arrays: depth 4 refused with maxDepth 3.
  assertInvalid(() => decodeMessage(fromHex("92 01 93 05 00 91 91 01"), { maxDepth: 3 }), "Ping");
  assertInvalid(() => decodeMessageJson('{"type":"Ping","data":{"x":[[1]]}}', { maxDepth: 3 }), "");
});

Deno.test("the JSON codec refuses unknown types, wrong types and bad base64", () => {
  assertInvalid(() => decodeMessageJson('{"type":"Nope","data":{}}'), "type");
  assertInvalid(
    () => decodeMessageJson('{"type":"Ping","data":{"clientTimeMs":"5"}}'),
    "Ping.clientTimeMs",
  );
  assertInvalid(() => decodeMessageJson("not json"), "");
  assertInvalid(
    () =>
      decodeMessageJson(
        '{"type":"OwnedUpdate","data":{"playerId":1,"entities":[{"netId":1,"transform":{},"velocity":{},"components":[{"componentId":1,"data":"@@"}]}]}}',
      ),
    "OwnedUpdate.entities[0].components[0].data",
  );
  // Missing fields default; extra fields are ignored.
  assertEquals(decodeMessageJson('{"type":"Ping","data":{"extra":1}}'), {
    type: "Ping",
    data: { clientTimeMs: 0, rttMs: 0 },
  });
});

Deno.test("messageDirection follows the schema", () => {
  assertEquals(messageDirection("Hello"), "toServer");
  assertEquals(messageDirection("Snapshot"), "toClient");
  assertEquals(messageDirection("OwnedUpdate"), "toServer");
});
