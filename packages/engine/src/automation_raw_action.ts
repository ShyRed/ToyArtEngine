/**
 * `__toyart.room.callAction(tag, payloadBase64)` (M10 contract §13.5): calls a Game Action by tag
 * with an already encoded payload, for e2e tests of Game Actions without generated code. The raw
 * codec copies one MessagePack value (the payload struct's array) from its input to its output, so
 * the bytes pass through unchanged while the wire limits still apply when they are read.
 *
 * @module
 */

import {
  CLIENT_DECODE_LIMITS,
  defineGameAction,
  type GameActionDescriptor,
  MessagePackReader,
  MessagePackWriter,
  payloadCodec,
} from "@toyart/net";

/** Copies the next MessagePack value of `reader` into `writer`. */
export function copyMessagePackValue(reader: MessagePackReader, writer: MessagePackWriter): void {
  switch (reader.peekType()) {
    case "nil":
      reader.readNil();
      writer.writeNil();
      return;
    case "bool":
      writer.writeBool(reader.readBool());
      return;
    case "int":
      writer.writeInt(reader.readInt());
      return;
    case "float": // float32 values widen to float64; every reader of a float field accepts both
      writer.writeFloat64(reader.readNumber());
      return;
    case "string":
      writer.writeString(reader.readString());
      return;
    case "bytes":
      writer.writeBytes(reader.readBytes());
      return;
    case "array": {
      const length = reader.readArrayHeader();
      writer.writeArrayHeader(length);
      for (let i = 0; i < length; i++) copyMessagePackValue(reader, writer);
      reader.endContainer();
      return;
    }
    case "map": {
      const length = reader.readMapHeader();
      writer.writeMapHeader(length);
      for (let i = 0; i < length * 2; i++) copyMessagePackValue(reader, writer);
      reader.endContainer();
      return;
    }
  }
}

/** A payload already encoded: the bytes of one MessagePack value. */
export interface RawPayload {
  readonly bytes: Uint8Array;
}

const rawCodec = payloadCodec<RawPayload>(
  "RawPayload",
  (writer, value) => {
    copyMessagePackValue(new MessagePackReader(value.bytes, CLIENT_DECODE_LIMITS), writer);
  },
  (reader) => {
    const writer = new MessagePackWriter(64);
    copyMessagePackValue(reader, writer);
    return { bytes: writer.view().slice() };
  },
  () => {},
);

/** A Game Action descriptor for `tag` whose request and result are raw payloads. */
export function rawGameAction(tag: number): GameActionDescriptor<RawPayload, RawPayload> {
  return defineGameAction(tag, `Raw${tag}`, rawCodec, rawCodec);
}

/** Standard base64 of `bytes`. */
export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** The bytes of standard base64 `text`. */
export function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
