/**
 * Game protocol descriptors and payload codecs (M10 contract §12.1, ADR 0072). Generated code
 * (`game_protocol.g.ts` of a Game, the built-in descriptors in `protocol.g.ts`) builds them with the
 * `define…` functions; the realtime client and `game.actions` take them to encode requests and
 * decode results, events and Entity messages. A payload is the MessagePack array of its struct and
 * travels as the `payload` bytes of an engine envelope.
 *
 * @module
 */

import { isToyArtError, type ValidationProblem } from "@toyart/core";
import { realtimeErrors } from "../realtime/realtime_errors.ts";
import { MessagePackReader } from "../wire/msgpack_reader.ts";
import { MessagePackWriter } from "../wire/msgpack_writer.ts";
import { CLIENT_DECODE_LIMITS, type WireLimits } from "../wire/wire_limits.ts";

/** Encodes and decodes one payload struct. Both directions check the schema's limits (TAE8114). */
export interface PayloadCodec<T> {
  /** Writes `value` (validated first); throws TAE8114 on a schema violation. */
  encode(value: T, writer: MessagePackWriter): void;
  /** Reads one value; throws TAE8114 on a schema violation. */
  decode(reader: MessagePackReader): T;
}

/** A Game error a Rule Handler answers with: a stable code and a String Table key. */
export interface GameErrorDef {
  readonly code: string;
  readonly key: string;
}

/** A Game Action: `game.actions.call(descriptor, request)`. */
export interface GameActionDescriptor<Req, Res> {
  readonly kind: "gameAction";
  readonly tag: number;
  readonly name: string;
  readonly request: PayloadCodec<Req>;
  readonly result: PayloadCodec<Res>;
}

/** A Game event: `game.actions.onEvent(descriptor, handler)`. */
export interface GameEventDescriptor<T> {
  readonly kind: "gameEvent";
  readonly tag: number;
  readonly name: string;
  readonly payload: PayloadCodec<T>;
}

/** An Entity message: `game.room.sendEntityMessage(entity, descriptor, payload)`. */
export interface EntityMessageDescriptor<T> {
  readonly kind: "entityMessage";
  readonly tag: number;
  readonly name: string;
  readonly payload: PayloadCodec<T>;
}

/**
 * A Critical Data payload type (M12 contract §3.3): the decoder of one tagged output of
 * `CriticalData`. Built-in tags 200–299, Game tags ≥ 10000.
 */
export interface CriticalDataDescriptor<T> {
  readonly kind: "criticalData";
  readonly tag: number;
  readonly name: string;
  readonly payload: PayloadCodec<T>;
  /** Decodes payload bytes; TAE8114 when they are malformed, break a limit or have trailing bytes. */
  decode(bytes: Uint8Array): T;
}

/** A data table: `game.tables.get(descriptor)`. */
export interface DataTableDescriptor<Row> {
  readonly kind: "dataTable";
  readonly name: string;
  readonly assetId: string;
  /** The row field that identifies a row. */
  readonly key: string;
  /** Parses one JSON row; pushes its problems (paths under `path`) and returns null when invalid. */
  parseRow(value: unknown, path: string, problems: ValidationProblem[]): Row | null;
}

/**
 * Wraps generated `write`/`read`/`check` functions of the struct `name` into a codec whose errors
 * are TAE8114 with the field path.
 */
export function payloadCodec<T>(
  name: string,
  write: (writer: MessagePackWriter, value: T) => void,
  read: (reader: MessagePackReader) => T,
  check: (value: T) => void,
): PayloadCodec<T> {
  return {
    encode(value, writer) {
      try {
        check(value);
      } catch (error) {
        throw asPayloadError(name, error);
      }
      write(writer, value);
    },
    decode(reader) {
      try {
        const value = read(reader);
        check(value);
        return value;
      } catch (error) {
        throw asPayloadError(name, error);
      }
    },
  };
}

/** A Game Action descriptor (generated code calls this). */
export function defineGameAction<Req, Res>(
  tag: number,
  name: string,
  request: PayloadCodec<Req>,
  result: PayloadCodec<Res>,
): GameActionDescriptor<Req, Res> {
  return Object.freeze({ kind: "gameAction", tag, name, request, result });
}

/** A Game event descriptor (generated code calls this). */
export function defineGameEvent<T>(
  tag: number,
  name: string,
  payload: PayloadCodec<T>,
): GameEventDescriptor<T> {
  return Object.freeze({ kind: "gameEvent", tag, name, payload });
}

/** An Entity message descriptor (generated code calls this). */
export function defineEntityMessage<T>(
  tag: number,
  name: string,
  payload: PayloadCodec<T>,
): EntityMessageDescriptor<T> {
  return Object.freeze({ kind: "entityMessage", tag, name, payload });
}

/** A Critical Data descriptor (generated code calls this). */
export function defineCriticalData<T>(
  tag: number,
  name: string,
  payload: PayloadCodec<T>,
): CriticalDataDescriptor<T> {
  return Object.freeze({
    kind: "criticalData",
    tag,
    name,
    payload,
    decode: (bytes: Uint8Array) => decodePayload(payload, bytes, name),
  });
}

/** A data table descriptor (generated code calls this). */
export function defineDataTable<Row>(
  name: string,
  assetId: string,
  key: string,
  parseRow: (value: unknown, path: string, problems: ValidationProblem[]) => Row | null,
): DataTableDescriptor<Row> {
  return Object.freeze({ kind: "dataTable", name, assetId, key, parseRow });
}

/** The payload bytes of `value` (a copy; TAE8114 when it breaks a limit). */
export function encodePayload<T>(codec: PayloadCodec<T>, value: T): Uint8Array {
  const writer = new MessagePackWriter(64);
  codec.encode(value, writer);
  return writer.view().slice();
}

/** Decodes payload bytes; TAE8114 when they are malformed, break a limit or have trailing bytes. */
export function decodePayload<T>(
  codec: PayloadCodec<T>,
  bytes: Uint8Array,
  name: string,
  limits: WireLimits = CLIENT_DECODE_LIMITS,
): T {
  let reader: MessagePackReader;
  try {
    reader = new MessagePackReader(bytes, limits);
  } catch (error) {
    throw asPayloadError(name, error);
  }
  const value = codec.decode(reader);
  if (!reader.isAtEnd()) {
    throw realtimeErrors.gamePayloadInvalid({
      payload: name,
      path: "",
      reason: "trailing bytes after the payload",
    });
  }
  return value;
}

/** A TAE8107 (wire codec) error as TAE8114 for payload `name`; other errors pass through. */
function asPayloadError(name: string, error: unknown): unknown {
  if (isToyArtError(error, "TAE8114")) return error;
  if (!isToyArtError(error, "TAE8107")) return error;
  const details = error.details as { path?: unknown; reason?: unknown };
  return realtimeErrors.gamePayloadInvalid({
    payload: name,
    path: typeof details.path === "string" ? details.path : "",
    reason: typeof details.reason === "string" ? details.reason : error.what,
  });
}
