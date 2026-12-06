/**
 * A bounded big-endian byte reader for Standard MIDI Files (AST-06, M15 contract §8.3): fixed
 * width integers, variable-length quantities and four-letter chunk ids. Every read past the
 * reader's end fails with TAE9811 naming the byte offset, so a truncated chunk or event never
 * reads garbage.
 *
 * @module
 */

import type { ToyArtError } from "@toyart/core";
import { audioRuntimeErrors } from "../audio_runtime_errors.ts";

/** Longest variable-length quantity of the SMF spec, bytes (values up to 0x0FFFFFFF). */
const MAX_VLQ_BYTES = 4;

/** Reads big-endian values from `bytes[start, end)`; failures name `source` (TAE9811). */
export class MidiReader {
  readonly #bytes: Uint8Array;
  readonly #end: number;
  readonly #source: string;
  #offset: number;

  /** A reader over `bytes[start, end)` (default the whole array). */
  constructor(bytes: Uint8Array, source: string, start = 0, end = bytes.length) {
    this.#bytes = bytes;
    this.#source = source;
    this.#offset = start;
    this.#end = Math.min(end, bytes.length);
  }

  /** Offset of the next byte in the whole file. */
  get offset(): number {
    return this.#offset;
  }

  /** Offset one past the last readable byte. */
  get end(): number {
    return this.#end;
  }

  /** Bytes left before the end. */
  get remaining(): number {
    return this.#end - this.#offset;
  }

  /** A reader over the next `length` bytes (a chunk body); this reader skips them. */
  sub(length: number, what: string): MidiReader {
    this.#need(length, what);
    const reader = new MidiReader(this.#bytes, this.#source, this.#offset, this.#offset + length);
    this.#offset += length;
    return reader;
  }

  /** The next byte without consuming it. */
  peek(what: string): number {
    this.#need(1, what);
    return this.#bytes[this.#offset];
  }

  /** One unsigned byte. */
  u8(what: string): number {
    this.#need(1, what);
    return this.#bytes[this.#offset++];
  }

  /** A big-endian unsigned 16-bit integer. */
  u16(what: string): number {
    this.#need(2, what);
    const value = (this.#bytes[this.#offset] << 8) | this.#bytes[this.#offset + 1];
    this.#offset += 2;
    return value;
  }

  /** A big-endian unsigned 24-bit integer. */
  u24(what: string): number {
    this.#need(3, what);
    const b = this.#bytes;
    const o = this.#offset;
    this.#offset += 3;
    return (b[o] << 16) | (b[o + 1] << 8) | b[o + 2];
  }

  /** A big-endian unsigned 32-bit integer. */
  u32(what: string): number {
    this.#need(4, what);
    const b = this.#bytes;
    const o = this.#offset;
    this.#offset += 4;
    return ((b[o] << 24) >>> 0) + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]);
  }

  /** Four ASCII characters (a chunk id). */
  chunkId(what: string): string {
    this.#need(4, what);
    const b = this.#bytes;
    const o = this.#offset;
    this.#offset += 4;
    return String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  }

  /** A variable-length quantity (7 bits per byte, high bit = more), at most 4 bytes. */
  vlq(what: string): number {
    const start = this.#offset;
    let value = 0;
    for (let i = 0; i < MAX_VLQ_BYTES; i++) {
      const byte = this.u8(what);
      value = value * 128 + (byte & 0x7f);
      if ((byte & 0x80) === 0) return value;
    }
    throw this.fail(`${what} is a variable-length quantity longer than 4 bytes`, start);
  }

  /** Skips `length` bytes. */
  skip(length: number, what: string): void {
    this.#need(length, what);
    this.#offset += length;
  }

  /** A copy-free view of the next `length` bytes. */
  bytes(length: number, what: string): Uint8Array {
    this.#need(length, what);
    const view = this.#bytes.subarray(this.#offset, this.#offset + length);
    this.#offset += length;
    return view;
  }

  /** The TAE9811 error for `reason` at `offset` (default the current offset). */
  fail(reason: string, offset = this.#offset): ToyArtError {
    return audioRuntimeErrors.invalidMidi({ source: this.#source, reason, offset });
  }

  #need(length: number, what: string): void {
    if (length < 0 || this.#offset + length > this.#end) {
      throw this.fail(
        `${what} is truncated (needs ${length} byte${length === 1 ? "" : "s"}, ${
          Math.max(this.#end - this.#offset, 0)
        } left)`,
      );
    }
  }
}
