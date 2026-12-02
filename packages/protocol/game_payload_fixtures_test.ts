/**
 * The TS half of the Game payload fixture (M10 contract §16.2): every case of
 * `schemas/fixtures/protocol/game-payloads.json` decodes with the generated TS codecs of the test
 * Game schema to its JSON form and encodes back to the same bytes. The C# half is
 * `GamePayloadFixtureTests.cs`; server Component blobs are checked there only (the client writes
 * them with `encodeValue`).
 */

import { assertEquals } from "@std/assert";
import { decodePayload, encodePayload, type PayloadCodec } from "@toyart/net";
import * as generated from "./testdata/generated/game_protocol.g.ts";

interface PayloadCase {
  readonly name: string;
  readonly kind: string;
  readonly type: string;
  readonly json: Record<string, unknown>;
  readonly msgpack: string;
}

const fixture = JSON.parse(
  await Deno.readTextFile(
    new URL("../../schemas/fixtures/protocol/game-payloads.json", import.meta.url),
  ),
) as { protocolVersion: number; cases: PayloadCase[] };

const codecs: Record<string, PayloadCodec<unknown>> = {
  CollectMarbleRequest: generated.CollectMarble.request as PayloadCodec<unknown>,
  CollectMarbleResult: generated.CollectMarble.result as PayloadCodec<unknown>,
  StoreBlobRequest: generated.StoreBlob.request as PayloadCodec<unknown>,
  StoreBlobResult: generated.StoreBlob.result as PayloadCodec<unknown>,
  MarbleCollectedEvent: generated.MarbleCollected.payload as PayloadCodec<unknown>,
  BumpMessage: generated.Bump.payload as PayloadCodec<unknown>,
  ItemDef: generated.ItemDefCodec as PayloadCodec<unknown>,
  TablePoint: generated.TablePointCodec as PayloadCodec<unknown>,
  MarbleField: generated.MarbleFieldDescriptor.payload as PayloadCodec<unknown>,
};

function fromHex(hex: string): Uint8Array {
  return hex === "" ? new Uint8Array(0) : Uint8Array.from(hex.split(" "), (p) => parseInt(p, 16));
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(" ");
}

/** The fixture's JSON form: bytes as base64. */
function toJson(value: unknown): unknown {
  if (value instanceof Uint8Array) return btoa(String.fromCharCode(...value));
  if (Array.isArray(value)) return value.map(toJson);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toJson(v)]));
  }
  return value;
}

Deno.test("the payload fixture is of the test protocol and covers every payload twice", () => {
  assertEquals(fixture.protocolVersion, generated.protocolVersion);
  for (const type of Object.keys(codecs)) {
    assertEquals(fixture.cases.filter((c) => c.type === type).length, 2, type);
  }
});

for (const payload of fixture.cases.filter((c) => c.kind !== "serverComponent")) {
  Deno.test(`payload ${payload.name}: bytes → value → bytes`, () => {
    const codec = codecs[payload.type];
    const value = decodePayload(codec, fromHex(payload.msgpack), payload.type);
    assertEquals(toJson(value), payload.json);
    assertEquals(toHex(encodePayload(codec, value)), payload.msgpack);
  });
}
