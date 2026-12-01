/**
 * The MessagePack writer of the wire codec (M09 contract §4.1). It writes every value in the
 * form MessagePack-CSharp writes it, so TS and C# produce identical bytes:
 *
 * - integers in the smallest form by value: `v ≥ 0` positive fixint (≤ 127), uint8, uint16,
 *   uint32, uint64; `v < 0` negative fixint (≥ −32), int8, int16, int32, int64;
 * - floats by declared width (float32 / float64);
 * - strings by UTF-8 byte length: fixstr (≤ 31), str8, str16, str32;
 * - bytes as bin8, bin16, bin32.
 *
 * One writer is reused across messages: `reset()` and write again; the buffer only grows.
 *
 * @module
 */

import { invalidMessage } from "./wire_path.ts";

const TWO_POW_32 = 4294967296;

/** Appends MessagePack values to a growable buffer. */
export class MessagePackWriter {
  #buffer: Uint8Array;
  #view: DataView;
  #length = 0;

  /** `initialCapacity` defaults to 1024 bytes; the buffer grows by doubling. */
  constructor(initialCapacity = 1024) {
    this.#buffer = new Uint8Array(Math.max(16, initialCapacity));
    this.#view = new DataView(this.#buffer.buffer);
  }

  /** Forgets everything written; the buffer is kept. */
  reset(): void {
    this.#length = 0;
  }

  /** Writes `nil`. */
  writeNil(): void {
    this.#ensure(1);
    this.#buffer[this.#length++] = 0xc0;
  }

  /** Writes `true` or `false`. */
  writeBool(value: boolean): void {
    this.#ensure(1);
    this.#buffer[this.#length++] = value ? 0xc3 : 0xc2;
  }

  /** Smallest form by value, MessagePack-CSharp rules; throws for non-integers and |v| > 2^53−1. */
  writeInt(value: number): void {
    if (!Number.isSafeInteger(value)) {
      throw invalidMessage("", null, `${value} is not an integer within ±2^53−1`);
    }
    this.#ensure(9);
    const buffer = this.#buffer;
    const view = this.#view;
    const at = this.#length;
    if (value >= 0) {
      if (value <= 0x7f) {
        buffer[at] = value;
        this.#length = at + 1;
      } else if (value <= 0xff) {
        buffer[at] = 0xcc;
        buffer[at + 1] = value;
        this.#length = at + 2;
      } else if (value <= 0xffff) {
        buffer[at] = 0xcd;
        view.setUint16(at + 1, value);
        this.#length = at + 3;
      } else if (value <= 0xffffffff) {
        buffer[at] = 0xce;
        view.setUint32(at + 1, value);
        this.#length = at + 5;
      } else {
        buffer[at] = 0xcf;
        view.setUint32(at + 1, Math.floor(value / TWO_POW_32));
        view.setUint32(at + 5, value % TWO_POW_32);
        this.#length = at + 9;
      }
    } else if (value >= -32) {
      buffer[at] = value & 0xff;
      this.#length = at + 1;
    } else if (value >= -128) {
      buffer[at] = 0xd0;
      view.setInt8(at + 1, value);
      this.#length = at + 2;
    } else if (value >= -32768) {
      buffer[at] = 0xd1;
      view.setInt16(at + 1, value);
      this.#length = at + 3;
    } else if (value >= -2147483648) {
      buffer[at] = 0xd2;
      view.setInt32(at + 1, value);
      this.#length = at + 5;
    } else {
      const high = Math.floor(value / TWO_POW_32);
      buffer[at] = 0xd3;
      view.setInt32(at + 1, high);
      view.setUint32(at + 5, value - high * TWO_POW_32);
      this.#length = at + 9;
    }
  }

  /** Writes a float32 (the value is rounded to single precision). */
  writeFloat32(value: number): void {
    this.#ensure(5);
    this.#buffer[this.#length] = 0xca;
    this.#view.setFloat32(this.#length + 1, value);
    this.#length += 5;
  }

  /** Writes a float64. */
  writeFloat64(value: number): void {
    this.#ensure(9);
    this.#buffer[this.#length] = 0xcb;
    this.#view.setFloat64(this.#length + 1, value);
    this.#length += 9;
  }

  /** Writes a UTF-8 string (lone surrogates become U+FFFD, as in TextEncoder and .NET). */
  writeString(value: string): void {
    const byteLength = utf8Length(value);
    this.#ensure(5 + byteLength);
    const buffer = this.#buffer;
    if (byteLength <= 31) {
      buffer[this.#length++] = 0xa0 | byteLength;
    } else if (byteLength <= 0xff) {
      buffer[this.#length++] = 0xd9;
      buffer[this.#length++] = byteLength;
    } else if (byteLength <= 0xffff) {
      buffer[this.#length] = 0xda;
      this.#view.setUint16(this.#length + 1, byteLength);
      this.#length += 3;
    } else {
      buffer[this.#length] = 0xdb;
      this.#view.setUint32(this.#length + 1, byteLength);
      this.#length += 5;
    }
    this.#length = writeUtf8(value, buffer, this.#length);
  }

  /** Writes binary data (bin8, bin16 or bin32). */
  writeBytes(value: Uint8Array): void {
    const length = value.length;
    this.#ensure(5 + length);
    if (length <= 0xff) {
      this.#buffer[this.#length++] = 0xc4;
      this.#buffer[this.#length++] = length;
    } else if (length <= 0xffff) {
      this.#buffer[this.#length] = 0xc5;
      this.#view.setUint16(this.#length + 1, length);
      this.#length += 3;
    } else {
      this.#buffer[this.#length] = 0xc6;
      this.#view.setUint32(this.#length + 1, length);
      this.#length += 5;
    }
    this.#buffer.set(value, this.#length);
    this.#length += length;
  }

  /** Starts an array of `length` values (fixarray, array16, array32). */
  writeArrayHeader(length: number): void {
    this.#writeContainerHeader(length, 0x90, 0xdc);
  }

  /** Starts a map of `length` key/value pairs (fixmap, map16, map32). */
  writeMapHeader(length: number): void {
    this.#writeContainerHeader(length, 0x80, 0xde);
  }

  /** View of the bytes written since reset (valid until the next write or reset). */
  view(): Uint8Array {
    return this.#buffer.subarray(0, this.#length);
  }

  /** Copy of the bytes written since reset. */
  toBytes(): Uint8Array {
    return this.#buffer.slice(0, this.#length);
  }

  #writeContainerHeader(length: number, fixBase: number, code16: number): void {
    if (!Number.isInteger(length) || length < 0 || length > 0xffffffff) {
      throw invalidMessage("", null, `container length ${length} is invalid`);
    }
    this.#ensure(5);
    if (length <= 15) {
      this.#buffer[this.#length++] = fixBase | length;
    } else if (length <= 0xffff) {
      this.#buffer[this.#length] = code16;
      this.#view.setUint16(this.#length + 1, length);
      this.#length += 3;
    } else {
      this.#buffer[this.#length] = code16 + 1;
      this.#view.setUint32(this.#length + 1, length);
      this.#length += 5;
    }
  }

  #ensure(extra: number): void {
    const needed = this.#length + extra;
    if (needed <= this.#buffer.length) return;
    let capacity = this.#buffer.length * 2;
    while (capacity < needed) capacity *= 2;
    const grown = new Uint8Array(capacity);
    grown.set(this.#buffer.subarray(0, this.#length));
    this.#buffer = grown;
    this.#view = new DataView(grown.buffer);
  }
}

/** UTF-8 byte length of a JS string (lone surrogates count as U+FFFD, 3 bytes). */
export function utf8Length(value: string): number {
  let length = 0;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x80) length += 1;
    else if (code < 0x800) length += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        length += 4;
        i++;
      } else {
        length += 3;
      }
    } else length += 3;
  }
  return length;
}

/** Writes `value` as UTF-8 at `offset`; returns the offset after it. The buffer must fit it. */
function writeUtf8(value: string, buffer: Uint8Array, offset: number): number {
  let at = offset;
  for (let i = 0; i < value.length; i++) {
    let code = value.charCodeAt(i);
    if (code < 0x80) {
      buffer[at++] = code;
      continue;
    }
    if (code < 0x800) {
      buffer[at++] = 0xc0 | (code >> 6);
      buffer[at++] = 0x80 | (code & 0x3f);
      continue;
    }
    if (code >= 0xd800 && code <= 0xdfff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (code <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i++;
        buffer[at++] = 0xf0 | (code >> 18);
        buffer[at++] = 0x80 | ((code >> 12) & 0x3f);
        buffer[at++] = 0x80 | ((code >> 6) & 0x3f);
        buffer[at++] = 0x80 | (code & 0x3f);
        continue;
      }
      code = 0xfffd;
    }
    buffer[at++] = 0xe0 | (code >> 12);
    buffer[at++] = 0x80 | ((code >> 6) & 0x3f);
    buffer[at++] = 0x80 | (code & 0x3f);
  }
  return at;
}
