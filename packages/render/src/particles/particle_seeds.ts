/**
 * Particle seed derivation without allocation (REN-15, U11): the exact results of core's
 * `deriveSeed` for the few shapes the particle system needs, kept in a `Uint32Array` slot.
 *
 * Why not call `deriveSeed`: its rest parameter allocates, and a uint32 above V8's small-integer
 * range returned from (or passed to) a call that is not inlined is boxed on the heap, which made the
 * particle allocation gate fail at random, depending on the hash value. Here every intermediate
 * value stays in a local or in the typed-array slot `value`.
 *
 * The hash is MurmurHash3_x86_32 over the canonical part encoding (CORE-10): an integer part is the
 * words `1, low32, high32`; a string part `2, UTF-8 byte length, the bytes zero-padded to words`.
 * Tested against `deriveSeed` (`particle_seeds_test.ts`).
 *
 * @module
 */

import { PARTICLE_PRESET_NAMES } from "./particle_presets.ts";

const TWO_POW_32 = 4294967296;
const TAG_INTEGER = 1;
const TAG_STRING = 2;
/** The string part of the default burst seed: deriveSeed(tick, "particleBurst", n). */
export const BURST_SEED_LABEL = "particleBurst";

/** Encoded words of every string part the particle system hashes. */
const STRING_WORDS: ReadonlyMap<string, Uint32Array> = new Map(
  [BURST_SEED_LABEL, ...PARTICLE_PRESET_NAMES].map((text) => [text, encodeString(text)]),
);

/** A derived Seed in a typed-array slot (see the module doc). */
export class ParticleSeeds {
  /** The current Seed (uint32). */
  readonly value = new Uint32Array(1);
  readonly #words = new Uint32Array(32);

  /** value = seed (normalized to uint32). */
  set(seed: number): this {
    this.value[0] = seed >>> 0;
    return this;
  }

  /** value = deriveSeed(value, part) for an integer part (a Tick, an index). */
  deriveInteger(part: number): this {
    const count = this.#writeInteger(0, part);
    this.#finish(count);
    return this;
  }

  /** value = deriveSeed(value, label) for a precomputed string part (a preset name). */
  deriveString(label: string): this {
    const count = this.#writeString(0, label);
    this.#finish(count);
    return this;
  }

  /** value = deriveSeed(tick, "particleBurst", index): the default seed of the n-th burst of a Tick. */
  burstTick(tick: number, index: number): this {
    this.value[0] = tick >>> 0;
    let count = this.#writeString(0, BURST_SEED_LABEL);
    count = this.#writeInteger(count, index);
    this.#finish(count);
    return this;
  }

  #writeInteger(at: number, part: number): number {
    this.#words[at] = TAG_INTEGER;
    this.#words[at + 1] = part >>> 0;
    this.#words[at + 2] = Math.floor(part / TWO_POW_32) >>> 0;
    return at + 3;
  }

  #writeString(at: number, text: string): number {
    const encoded = STRING_WORDS.get(text);
    if (encoded === undefined) throw new Error(`particle seed label "${text}" is not precomputed`);
    this.#words.set(encoded, at);
    return at + encoded.length;
  }

  /** MurmurHash3 of the first `count` words, seeded with `value`, written back to `value`. */
  #finish(count: number): void {
    const words = this.#words;
    let h = this.value[0];
    for (let index = 0; index < count; index++) {
      let k = Math.imul(words[index], 0xcc9e2d51);
      k = (k << 15) | (k >>> 17);
      k = Math.imul(k, 0x1b873593);
      h ^= k;
      h = (h << 13) | (h >>> 19);
      h = (Math.imul(h, 5) + 0xe6546b64) | 0;
    }
    h ^= count * 4;
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    this.value[0] = h;
  }
}

/** The canonical words of a string part: tag, UTF-8 byte length, bytes padded to words. */
function encodeString(text: string): Uint32Array {
  const bytes = new TextEncoder().encode(text);
  const words = new Uint32Array(2 + Math.ceil(bytes.length / 4));
  words[0] = TAG_STRING;
  words[1] = bytes.length;
  for (let index = 0; index < bytes.length; index++) {
    words[2 + (index >> 2)] |= bytes[index] << (8 * (index & 3));
  }
  return words;
}
