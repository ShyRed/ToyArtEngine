/**
 * The MessagePack reader of the wire codec (M09 contract §4.1). It enforces {@link WireLimits}
 * (whole-message size at construction, nesting depth on every container header) and throws
 * `ToyArtError` TAE8107 with the byte offset on any problem. Extension types are not part of the
 * protocol and are refused.
 *
 * Containers: `readArrayHeader()` / `readMapHeader()` count one level of depth; the caller reads
 * the items, then calls `endContainer()`.
 *
 * @module
 */

import { invalidMessage } from "./wire_path.ts";
import type { WireLimits } from "./wire_limits.ts";

const TWO_POW_32 = 4294967296;
/** The high 32-bit word of an unsigned 64-bit integer must stay below this for 2^53−1. */
const MAX_SAFE_HIGH = 0x200000;

const utf8Decoder = new TextDecoder();

/** The MessagePack family of the next value. */
export type MessagePackType =
  | "nil"
  | "bool"
  | "int"
  | "float"
  | "string"
  | "bytes"
  | "array"
  | "map";

/** Reads MessagePack values from one message. */
export class MessagePackReader {
  readonly #bytes: Uint8Array;
  readonly #view: DataView;
  readonly #limits: WireLimits;
  #offset = 0;
  #depth = 0;

  /** Throws TAE8107 when `bytes` is larger than `limits.maxBytes`. */
  constructor(bytes: Uint8Array, limits: WireLimits) {
    if (bytes.length > limits.maxBytes) {
      throw invalidMessage("", 0, `${bytes.length} bytes exceed the limit of ${limits.maxBytes}`);
    }
    this.#bytes = bytes;
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.#limits = limits;
  }

  /** Byte offset of the next value. */
  get offset(): number {
    return this.#offset;
  }

  /** The family of the next value (does not consume it). */
  peekType(): MessagePackType {
    const code = this.#peekByte();
    if (code <= 0x7f || code >= 0xe0) return "int";
    if (code <= 0x8f) return "map";
    if (code <= 0x9f) return "array";
    if (code <= 0xbf) return "string";
    switch (code) {
      case 0xc0:
        return "nil";
      case 0xc2:
      case 0xc3:
        return "bool";
      case 0xc4:
      case 0xc5:
      case 0xc6:
        return "bytes";
      case 0xca:
      case 0xcb:
        return "float";
      case 0xcc:
      case 0xcd:
      case 0xce:
      case 0xcf:
      case 0xd0:
      case 0xd1:
      case 0xd2:
      case 0xd3:
        return "int";
      case 0xd9:
      case 0xda:
      case 0xdb:
        return "string";
      case 0xdc:
      case 0xdd:
        return "array";
      case 0xde:
      case 0xdf:
        return "map";
      default:
        throw this.#error(`unsupported MessagePack type 0x${code.toString(16)}`);
    }
  }

  /** Consumes a `nil`. */
  readNil(): void {
    if (this.#peekByte() !== 0xc0) throw this.#unexpected("nil");
    this.#offset++;
  }

  /** Consumes a boolean. */
  readBool(): boolean {
    const code = this.#peekByte();
    if (code !== 0xc2 && code !== 0xc3) throw this.#unexpected("a boolean");
    this.#offset++;
    return code === 0xc3;
  }

  /** Any integer form; throws beyond ±2^53−1. */
  readInt(): number {
    const code = this.#peekByte();
    if (code <= 0x7f) {
      this.#offset++;
      return code;
    }
    if (code >= 0xe0) {
      this.#offset++;
      return code - 0x100;
    }
    const at = this.#offset + 1;
    switch (code) {
      case 0xcc:
        this.#need(2);
        this.#offset += 2;
        return this.#bytes[at];
      case 0xcd:
        this.#need(3);
        this.#offset += 3;
        return this.#view.getUint16(at);
      case 0xce:
        this.#need(5);
        this.#offset += 5;
        return this.#view.getUint32(at);
      case 0xcf: {
        this.#need(9);
        const high = this.#view.getUint32(at);
        if (high >= MAX_SAFE_HIGH) throw this.#error("integer beyond ±2^53−1");
        this.#offset += 9;
        return high * TWO_POW_32 + this.#view.getUint32(at + 4);
      }
      case 0xd0:
        this.#need(2);
        this.#offset += 2;
        return this.#view.getInt8(at);
      case 0xd1:
        this.#need(3);
        this.#offset += 3;
        return this.#view.getInt16(at);
      case 0xd2:
        this.#need(5);
        this.#offset += 5;
        return this.#view.getInt32(at);
      case 0xd3: {
        this.#need(9);
        const high = this.#view.getInt32(at);
        const value = high * TWO_POW_32 + this.#view.getUint32(at + 4);
        if (!Number.isSafeInteger(value)) throw this.#error("integer beyond ±2^53−1");
        this.#offset += 9;
        return value;
      }
      default:
        throw this.#unexpected("an integer");
    }
  }

  /** An integer or float form. */
  readNumber(): number {
    const code = this.#peekByte();
    if (code === 0xca) {
      this.#need(5);
      const value = this.#view.getFloat32(this.#offset + 1);
      this.#offset += 5;
      return value;
    }
    if (code === 0xcb) {
      this.#need(9);
      const value = this.#view.getFloat64(this.#offset + 1);
      this.#offset += 9;
      return value;
    }
    if (this.peekType() !== "int") throw this.#unexpected("a number");
    return this.readInt();
  }

  /** A string (invalid UTF-8 sequences become U+FFFD). */
  readString(): string {
    const code = this.#peekByte();
    let length: number;
    let header: number;
    if (code >= 0xa0 && code <= 0xbf) {
      length = code & 0x1f;
      header = 1;
    } else if (code === 0xd9) {
      this.#need(2);
      length = this.#bytes[this.#offset + 1];
      header = 2;
    } else if (code === 0xda) {
      this.#need(3);
      length = this.#view.getUint16(this.#offset + 1);
      header = 3;
    } else if (code === 0xdb) {
      this.#need(5);
      length = this.#view.getUint32(this.#offset + 1);
      header = 5;
    } else {
      throw this.#unexpected("a string");
    }
    this.#need(header + length);
    const start = this.#offset + header;
    this.#offset = start + length;
    return length === 0 ? "" : utf8Decoder.decode(this.#bytes.subarray(start, start + length));
  }

  /** Binary data (a copy). */
  readBytes(): Uint8Array {
    const code = this.#peekByte();
    let length: number;
    let header: number;
    if (code === 0xc4) {
      this.#need(2);
      length = this.#bytes[this.#offset + 1];
      header = 2;
    } else if (code === 0xc5) {
      this.#need(3);
      length = this.#view.getUint16(this.#offset + 1);
      header = 3;
    } else if (code === 0xc6) {
      this.#need(5);
      length = this.#view.getUint32(this.#offset + 1);
      header = 5;
    } else {
      throw this.#unexpected("bytes");
    }
    this.#need(header + length);
    const start = this.#offset + header;
    this.#offset = start + length;
    return this.#bytes.slice(start, start + length);
  }

  /** Starts an array; returns its length. Counts one level of depth. */
  readArrayHeader(): number {
    const start = this.#offset;
    const code = this.#peekByte();
    let length: number;
    if (code >= 0x90 && code <= 0x9f) {
      length = code & 0x0f;
      this.#offset += 1;
    } else if (code === 0xdc) {
      this.#need(3);
      length = this.#view.getUint16(this.#offset + 1);
      this.#offset += 3;
    } else if (code === 0xdd) {
      this.#need(5);
      length = this.#view.getUint32(this.#offset + 1);
      this.#offset += 5;
    } else {
      throw this.#unexpected("an array");
    }
    this.#enter(length, start);
    return length;
  }

  /** Starts a map; returns its number of key/value pairs. Counts one level of depth. */
  readMapHeader(): number {
    const start = this.#offset;
    const code = this.#peekByte();
    let length: number;
    if (code >= 0x80 && code <= 0x8f) {
      length = code & 0x0f;
      this.#offset += 1;
    } else if (code === 0xde) {
      this.#need(3);
      length = this.#view.getUint16(this.#offset + 1);
      this.#offset += 3;
    } else if (code === 0xdf) {
      this.#need(5);
      length = this.#view.getUint32(this.#offset + 1);
      this.#offset += 5;
    } else {
      throw this.#unexpected("a map");
    }
    this.#enter(length * 2, start);
    return length;
  }

  /** Ends the innermost array or map. */
  endContainer(): void {
    if (this.#depth === 0) throw this.#error("endContainer() without an open container");
    this.#depth--;
  }

  /** Skips one value, containers included (extra trailing fields). Depth limits still apply. */
  skip(): void {
    switch (this.peekType()) {
      case "nil":
        this.readNil();
        return;
      case "bool":
        this.readBool();
        return;
      case "int":
      case "float":
        this.readNumber();
        return;
      case "string":
        this.readString();
        return;
      case "bytes":
        this.readBytes();
        return;
      case "array": {
        const length = this.readArrayHeader();
        for (let i = 0; i < length; i++) this.skip();
        this.endContainer();
        return;
      }
      case "map": {
        const length = this.readMapHeader();
        for (let i = 0; i < length * 2; i++) this.skip();
        this.endContainer();
        return;
      }
    }
  }

  /** True when every byte was consumed. */
  isAtEnd(): boolean {
    return this.#offset >= this.#bytes.length;
  }

  #enter(items: number, start: number): void {
    // Every item takes at least one byte: a larger count can only be a lie.
    if (items > this.#bytes.length - this.#offset) {
      throw this.#error(`container of ${items} items is longer than the message`);
    }
    if (this.#depth + 1 > this.#limits.maxDepth) {
      throw invalidMessage("", start, `nesting deeper than ${this.#limits.maxDepth}`);
    }
    this.#depth++;
  }

  #peekByte(): number {
    if (this.#offset >= this.#bytes.length) throw this.#error("unexpected end of message");
    return this.#bytes[this.#offset];
  }

  #need(count: number): void {
    if (this.#offset + count > this.#bytes.length) throw this.#error("unexpected end of message");
  }

  #unexpected(expected: string): Error {
    return this.#error(`expected ${expected}, found 0x${this.#peekByte().toString(16)}`);
  }

  #error(reason: string): Error {
    return invalidMessage("", this.#offset, reason);
  }
}
