/**
 * A tiny hand-written Game protocol for the M10 client tests (what a Game's generated
 * `game_protocol.g.ts` holds): the Game Action `TestCollect` (tag 10001), the Game event
 * `TestScored` (10200) and the Entity message `TestBump` (10100).
 *
 * Tests only; import it by relative path.
 *
 * @module
 */

import {
  defineEntityMessage,
  defineGameAction,
  defineGameEvent,
  encodePayload,
  payloadCodec,
} from "../game/descriptors.ts";
import { realtimeErrors } from "../realtime/realtime_errors.ts";
import type { MessagePackReader } from "../wire/msgpack_reader.ts";
import type { MessagePackWriter } from "../wire/msgpack_writer.ts";

/** `TestCollect` request. */
export interface TestCollectRequest {
  stableId: string;
}
/** `TestCollect` result. */
export interface TestCollectResult {
  count: number;
}
/** `TestScored` event. */
export interface TestScoredEvent {
  total: number;
}
/** `TestBump` Entity message. */
export interface TestBumpMessage {
  x: number;
  z: number;
}

function invalid(path: string, reason: string): never {
  throw realtimeErrors.invalidMessage({ path, offset: null, reason });
}

const collectRequest = payloadCodec<TestCollectRequest>(
  "TestCollectRequest",
  (writer: MessagePackWriter, value) => {
    writer.writeArrayHeader(1);
    writer.writeString(value.stableId);
  },
  (reader: MessagePackReader) => {
    if (reader.readArrayHeader() !== 1) invalid("", "expected 1 field");
    return { stableId: reader.readString() };
  },
  (value) => {
    if (typeof value.stableId !== "string" || value.stableId.length > 128) {
      invalid("stableId", "a string of at most 128 characters");
    }
  },
);

const intCodec = <T extends Record<string, number>>(name: string, field: keyof T & string) =>
  payloadCodec<T>(
    name,
    (writer: MessagePackWriter, value) => {
      writer.writeArrayHeader(1);
      writer.writeInt(value[field]);
    },
    (reader: MessagePackReader) => {
      if (reader.readArrayHeader() !== 1) invalid("", "expected 1 field");
      return { [field]: reader.readInt() } as T;
    },
    (value) => {
      if (!Number.isInteger(value[field]) || value[field] < 0) invalid(field, "a non-negative int");
    },
  );

const bump = payloadCodec<TestBumpMessage>(
  "TestBumpMessage",
  (writer: MessagePackWriter, value) => {
    writer.writeArrayHeader(2);
    writer.writeFloat64(value.x);
    writer.writeFloat64(value.z);
  },
  (reader: MessagePackReader) => {
    if (reader.readArrayHeader() !== 2) invalid("", "expected 2 fields");
    return { x: reader.readNumber(), z: reader.readNumber() };
  },
  (value) => {
    if (!Number.isFinite(value.x)) invalid("x", "a finite number");
    if (!Number.isFinite(value.z)) invalid("z", "a finite number");
  },
);

/** Game Action 10001: collect something by Stable ID; the result is the new count. */
export const TestCollect = defineGameAction(
  10001,
  "TestCollect",
  collectRequest,
  intCodec<{ count: number }>("TestCollectResult", "count"),
);

/** Game event 10200. */
export const TestScored = defineGameEvent(
  10200,
  "TestScored",
  intCodec<{ total: number }>("TestScoredEvent", "total"),
);

/** Entity message 10100: a push. */
export const TestBump = defineEntityMessage(10100, "TestBump", bump);

/** The payload bytes of a `TestCollect` result. */
export function collectResultBytes(count: number): Uint8Array {
  return encodePayload(TestCollect.result, { count });
}
