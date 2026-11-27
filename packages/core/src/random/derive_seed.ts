/**
 * Hierarchical Seeds (CORE-10): `deriveSeed(seed, ...parts)` is MurmurHash3_x86_32 over tagged
 * little-endian words, identical in TS and C# (§9.1 of the M01 contract).
 *
 * The canonical encoding of the parts, as little-endian 32-bit words:
 *
 * - integer `n`: `1`, `low32(n)`, `high32(n)` (two's complement int64);
 * - string: `2`, UTF-8 byte length, the UTF-8 bytes zero-padded to a multiple of 4.
 *
 * @module
 */

import { coreErrors } from "../errors/core_errors.ts";
import { murmur3Finish, murmur3MixBlock } from "./murmur3.ts";

/** Seed: uint32 (other numbers are normalized with >>> 0). */
export type Seed = number;
/** A safe integer or a well-formed string. */
export type SeedPart = number | string;

const TWO_POW_32 = 4294967296;
const TAG_INTEGER = 1;
const TAG_STRING = 2;

/**
 * Hierarchical Seed: `deriveSeed(deriveSeed(worldSeed, "chunk", cx, cz), "trees")`.
 * A number part that is not a safe integer throws TAE1301; a string with a lone surrogate TAE1302.
 *
 * The words are streamed into the hash, so the only allocation is the rest array.
 */
export function deriveSeed(seed: Seed, ...parts: SeedPart[]): Seed {
  // Validate everything first, so a bad part never leaves the shared stream half-used.
  for (let i = 0; i < parts.length; i++) assertValidSeedPart(parts[i]);

  stream.reset(seed);
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (typeof part === "number") {
      stream.word(TAG_INTEGER);
      stream.word(low32(part));
      stream.word(high32(part));
    } else {
      stream.word(TAG_STRING);
      stream.word(utf8ByteLength(part));
      streamUtf8(part);
      stream.padToWord();
    }
  }
  return stream.finish();
}

/**
 * The canonical byte encoding of `parts` that {@link deriveSeed} hashes (built as a buffer, the
 * way the §9.2 reference does). Tests use it to check the encoding against the shared vectors;
 * `murmur3(encodeSeedParts(parts), seed) === deriveSeed(seed, ...parts)`.
 */
export function encodeSeedParts(parts: readonly SeedPart[]): Uint8Array {
  const words: number[] = [];
  const encoder = new TextEncoder();
  for (const part of parts) {
    assertValidSeedPart(part);
    if (typeof part === "number") {
      words.push(TAG_INTEGER, low32(part), high32(part));
    } else {
      const bytes = encoder.encode(part);
      words.push(TAG_STRING, bytes.length);
      for (let i = 0; i < bytes.length; i += 4) {
        words.push(
          (bytes[i] | ((bytes[i + 1] ?? 0) << 8) | ((bytes[i + 2] ?? 0) << 16) |
            ((bytes[i + 3] ?? 0) << 24)) >>> 0,
        );
      }
    }
  }
  const out = new Uint8Array(words.length * 4);
  const view = new DataView(out.buffer);
  words.forEach((word, i) => view.setUint32(i * 4, word, true));
  return out;
}

/** Throws TAE1301 for a number that is not a safe integer, TAE1302 for a lone surrogate. */
function assertValidSeedPart(part: unknown): void {
  if (typeof part === "number") {
    if (!Number.isSafeInteger(part)) throw coreErrors.invalidSeedPart({ part });
  } else if (typeof part === "string") {
    if (!part.isWellFormed()) throw coreErrors.invalidSeedString({ part });
  } else {
    // Only reachable from untyped callers (JS, JSON); reported like a bad number part.
    throw coreErrors.invalidSeedPart({ part });
  }
}

/** Low 32 bits of a safe integer's two's complement int64 form. */
function low32(n: number): number {
  return n >>> 0;
}

/** High 32 bits of a safe integer's two's complement int64 form (exact: division by 2^32). */
function high32(n: number): number {
  return Math.floor(n / TWO_POW_32) >>> 0;
}

/** UTF-8 byte length of a well-formed string. */
function utf8ByteLength(text: string): number {
  let length = 0;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (unit < 0x80) length += 1;
    else if (unit < 0x800) length += 2;
    else if (unit >= 0xd800 && unit <= 0xdbff) {
      // A surrogate pair (well-formed, so the low half follows) is one 4-byte code point.
      length += 4;
      i++;
    } else length += 3;
  }
  return length;
}

/** Streams the UTF-8 bytes of a well-formed string. */
function streamUtf8(text: string): void {
  for (let i = 0; i < text.length; i++) {
    const codePoint = text.codePointAt(i)!;
    if (codePoint < 0x80) {
      stream.byte(codePoint);
    } else if (codePoint < 0x800) {
      stream.byte(0xc0 | (codePoint >> 6));
      stream.byte(0x80 | (codePoint & 0x3f));
    } else if (codePoint < 0x10000) {
      stream.byte(0xe0 | (codePoint >> 12));
      stream.byte(0x80 | ((codePoint >> 6) & 0x3f));
      stream.byte(0x80 | (codePoint & 0x3f));
    } else {
      stream.byte(0xf0 | (codePoint >> 18));
      stream.byte(0x80 | ((codePoint >> 12) & 0x3f));
      stream.byte(0x80 | ((codePoint >> 6) & 0x3f));
      stream.byte(0x80 | (codePoint & 0x3f));
      i++; // the low surrogate
    }
  }
}

/**
 * Feeds little-endian words and single bytes into MurmurHash3_x86_32 without a buffer. Every
 * input is a whole number of words (strings are zero-padded), so the hash never has a tail.
 */
class WordStream {
  #hash = 0;
  #byteLength = 0;
  #pending = 0;
  #pendingBytes = 0;

  /** Starts a new hash with `seed` as the murmur3 seed. */
  reset(seed: number): void {
    this.#hash = seed >>> 0;
    this.#byteLength = 0;
    this.#pending = 0;
    this.#pendingBytes = 0;
  }

  /** Mixes one whole word. Only called on a word boundary. */
  word(value: number): void {
    this.#mix(value);
  }

  /** Appends one byte; every fourth byte completes a word. */
  byte(value: number): void {
    this.#pending |= value << (8 * this.#pendingBytes);
    this.#pendingBytes++;
    if (this.#pendingBytes === 4) this.#flushPending();
  }

  /** Zero-pads the bytes appended since the last word boundary to a whole word. */
  padToWord(): void {
    if (this.#pendingBytes > 0) this.#flushPending();
  }

  /** The finished hash. */
  finish(): number {
    return murmur3Finish(this.#hash, this.#byteLength);
  }

  #flushPending(): void {
    this.#mix(this.#pending);
    this.#pending = 0;
    this.#pendingBytes = 0;
  }

  #mix(word: number): void {
    this.#hash = murmur3MixBlock(this.#hash, word);
    this.#byteLength += 4;
  }
}

/** Shared by every call: deriveSeed is synchronous and never re-enters itself. */
const stream = new WordStream();
