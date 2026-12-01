/**
 * The generic value codec for opaque Component blobs (M09 contract §4.1, §10.4): plain JSON-like
 * data only. Objects become maps with keys in insertion order, integers use the smallest form,
 * other numbers float64, `Uint8Array` bin. `undefined`, functions, symbols, bigints and class
 * instances are refused with TAE8107 (the replication layer reports TAE8109).
 *
 * @module
 */

import { MessagePackReader } from "./msgpack_reader.ts";
import type { MessagePackWriter } from "./msgpack_writer.ts";
import type { WireLimits } from "./wire_limits.ts";
import { invalidMessage, withPathSegment } from "./wire_path.ts";

/** Nesting limit of `encodeValue` (guards against cycles). */
const MAX_ENCODE_DEPTH = 64;

/** Writes `value` as one MessagePack value. Throws TAE8107 with the path for unsupported data. */
export function encodeValue(value: unknown, writer: MessagePackWriter): void {
  writeValue(value, writer, 0);
}

function writeValue(value: unknown, writer: MessagePackWriter, depth: number): void {
  if (value === null) {
    writer.writeNil();
    return;
  }
  switch (typeof value) {
    case "boolean":
      writer.writeBool(value);
      return;
    case "number":
      if (Number.isSafeInteger(value)) writer.writeInt(value);
      else writer.writeFloat64(value);
      return;
    case "string":
      writer.writeString(value);
      return;
    case "object":
      break;
    default:
      throw invalidMessage("", null, `${typeof value} is not encodable`);
  }
  if (depth >= MAX_ENCODE_DEPTH) {
    throw invalidMessage("", null, `nesting deeper than ${MAX_ENCODE_DEPTH} (a cycle?)`);
  }
  if (value instanceof Uint8Array) {
    writer.writeBytes(value);
    return;
  }
  if (Array.isArray(value)) {
    writer.writeArrayHeader(value.length);
    for (let i = 0; i < value.length; i++) {
      try {
        writeValue(value[i], writer, depth + 1);
      } catch (error) {
        throw withPathSegment(error, i);
      }
    }
    return;
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw invalidMessage("", null, "only plain objects, arrays and Uint8Array are encodable");
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  writer.writeMapHeader(keys.length);
  for (const key of keys) {
    writer.writeString(key);
    try {
      writeValue(record[key], writer, depth + 1);
    } catch (error) {
      throw withPathSegment(error, key);
    }
  }
}

/** Reads one MessagePack value written by {@link encodeValue}; the bytes must hold exactly one. */
export function decodeValue(bytes: Uint8Array, limits: WireLimits): unknown {
  const reader = new MessagePackReader(bytes, limits);
  const value = readValue(reader);
  if (!reader.isAtEnd()) throw invalidMessage("", reader.offset, "trailing bytes after the value");
  return value;
}

function readValue(reader: MessagePackReader): unknown {
  switch (reader.peekType()) {
    case "nil":
      reader.readNil();
      return null;
    case "bool":
      return reader.readBool();
    case "int":
    case "float":
      return reader.readNumber();
    case "string":
      return reader.readString();
    case "bytes":
      return reader.readBytes();
    case "array": {
      const length = reader.readArrayHeader();
      const items: unknown[] = [];
      for (let i = 0; i < length; i++) {
        try {
          items.push(readValue(reader));
        } catch (error) {
          throw withPathSegment(error, i);
        }
      }
      reader.endContainer();
      return items;
    }
    case "map": {
      const length = reader.readMapHeader();
      const record: Record<string, unknown> = {};
      for (let i = 0; i < length; i++) {
        if (reader.peekType() !== "string") {
          throw invalidMessage("", reader.offset, "map keys must be strings");
        }
        const key = reader.readString();
        let item: unknown;
        try {
          item = readValue(reader);
        } catch (error) {
          throw withPathSegment(error, key);
        }
        // defineProperty keeps a "__proto__" key an own data property.
        Object.defineProperty(record, key, {
          value: item,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      reader.endContainer();
      return record;
    }
  }
}
