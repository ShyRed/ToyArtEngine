/**
 * The seeded PRNG (CORE-10): xoshiro128**, bit-identical to
 * `ToyArtEngine.Server.Generation.SeededRandom` (§9 of the M01 contract).
 *
 * Only 32-bit integer operations and exact double divisions are used, so the TS and C#
 * sequences match bit for bit (asserted by the shared `random_vectors.v1.json`).
 *
 * @module
 */

import { coreErrors } from "../errors/core_errors.ts";
import { deriveSeed, type Seed, type SeedPart } from "./derive_seed.ts";
import { fmix32, rotl32 } from "./murmur3.ts";

const TWO_POW_32 = 4294967296;
const INT32_MIN = -2147483648;
const INT32_MAX = 2147483647;
/** The golden-ratio increment of the seeding sequence. */
const SEED_INCREMENT = 0x9e3779b9;

/** xoshiro128** PRNG. Identical sequences to ToyArtEngine.Server.Generation.SeededRandom. */
export class SeededRandom {
  #s0 = 0;
  #s1 = 0;
  #s2 = 0;
  #s3 = 0;
  /** The Seed this generator was created from (fromState: 0). */
  readonly seed: Seed;

  /** Seeds the state with `x += 0x9E3779B9; s[i] = fmix32(x)` four times. */
  constructor(seed: Seed) {
    this.seed = seed >>> 0;
    let x = this.seed;
    x = (x + SEED_INCREMENT) >>> 0;
    this.#s0 = fmix32(x);
    x = (x + SEED_INCREMENT) >>> 0;
    this.#s1 = fmix32(x);
    x = (x + SEED_INCREMENT) >>> 0;
    this.#s2 = fmix32(x);
    x = (x + SEED_INCREMENT) >>> 0;
    this.#s3 = fmix32(x);
  }

  /**
   * Resume from saved state words. Each word is normalized with `>>> 0`.
   * An all-zero state (xoshiro's one fixed point, which only ever yields 0) throws TAE1303.
   */
  static fromState(state: readonly [number, number, number, number]): SeededRandom {
    // A generator resumed from state has no Seed of its own, so `seed` is 0.
    const random = new SeededRandom(0);
    random.setState(state);
    return random;
  }

  /** The four state words, for Saves. */
  getState(): [number, number, number, number] {
    return [this.#s0, this.#s1, this.#s2, this.#s3];
  }

  /**
   * Replace the four state words (normalized with `>>> 0`). An all-zero state throws TAE1303.
   * `seed` is unchanged, so `derive` still uses the original Seed.
   */
  setState(state: readonly [number, number, number, number]): void {
    const s0 = state[0] >>> 0;
    const s1 = state[1] >>> 0;
    const s2 = state[2] >>> 0;
    const s3 = state[3] >>> 0;
    if ((s0 | s1 | s2 | s3) === 0) {
      throw coreErrors.invalidRandomArguments({
        method: "setState",
        reason: "the state words must not all be zero",
      });
    }
    this.#s0 = s0;
    this.#s1 = s1;
    this.#s2 = s2;
    this.#s3 = s3;
  }

  /** Next raw uint32. */
  nextUint32(): number {
    const result = Math.imul(rotl32(Math.imul(this.#s1, 5) >>> 0, 7), 9) >>> 0;
    const t = (this.#s1 << 9) >>> 0;
    this.#s2 = (this.#s2 ^ this.#s0) >>> 0;
    this.#s3 = (this.#s3 ^ this.#s1) >>> 0;
    this.#s1 = (this.#s1 ^ this.#s2) >>> 0;
    this.#s0 = (this.#s0 ^ this.#s3) >>> 0;
    this.#s2 = (this.#s2 ^ t) >>> 0;
    this.#s3 = rotl32(this.#s3, 11);
    return result;
  }

  /** [0, 1): nextUint32() / 2^32 (exact in both languages). */
  float(): number {
    return this.nextUint32() / TWO_POW_32;
  }

  /** [min, max): min + float() * (max - min). */
  range(min: number, max: number): number {
    return min + this.float() * (max - min);
  }

  /** Integer in [min, max], both inclusive, int32 bounds, unbiased (rejection). TAE1303 if min > max or not int32. */
  int(min: number, max: number): number {
    if (!isInt32(min) || !isInt32(max)) {
      throw coreErrors.invalidRandomArguments({
        method: "int",
        reason: `bounds ${min} and ${max} must be int32 integers`,
      });
    }
    if (min > max) {
      throw coreErrors.invalidRandomArguments({
        method: "int",
        reason: `min ${min} is greater than max ${max}`,
      });
    }
    const n = max - min + 1;
    if (n === TWO_POW_32) return min + this.nextUint32();
    // Reject the top values that would make `r % n` favour small results.
    const limit = TWO_POW_32 - (TWO_POW_32 % n);
    let r = this.nextUint32();
    while (r >= limit) r = this.nextUint32();
    return min + (r % n);
  }

  /** float() < probability. */
  chance(probability: number): boolean {
    return this.float() < probability;
  }

  /** items[int(0, length - 1)]; TAE1303 when empty. */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw coreErrors.invalidRandomArguments({ method: "pick", reason: "the list is empty" });
    }
    return items[this.int(0, items.length - 1)];
  }

  /** r = float() * sum (left to right); subtract weights in order; first index where r < 0; rounding fallback = last positive weight. TAE1303 for negative/no positive weights. */
  weightedIndex(weights: readonly number[]): number {
    let sum = 0;
    let lastPositive = -1;
    for (let i = 0; i < weights.length; i++) {
      const weight = weights[i];
      if (!(weight >= 0) || weight === Infinity) {
        throw coreErrors.invalidRandomArguments({
          method: "weightedIndex",
          reason: `weight ${i} is ${weight}; weights must be finite and non-negative`,
        });
      }
      sum += weight;
      if (weight > 0) lastPositive = i;
    }
    if (lastPositive < 0) {
      throw coreErrors.invalidRandomArguments({
        method: "weightedIndex",
        reason: "no weight is positive",
      });
    }
    if (sum === Infinity) {
      throw coreErrors.invalidRandomArguments({
        method: "weightedIndex",
        reason: "the weights add up to more than a double can hold",
      });
    }

    let r = this.float() * sum;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r < 0) return i;
    }
    // Rounding can leave r at exactly 0 after the last subtraction.
    return lastPositive;
  }

  /** Fisher-Yates in place: i from length-1 down to 1, j = int(0, i). Returns `items`. */
  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i >= 1; i--) {
      const j = this.int(0, i);
      const swap = items[i];
      items[i] = items[j];
      items[j] = swap;
    }
    return items;
  }

  /** New independent generator from this generator's Seed (not its position): new SeededRandom(deriveSeed(this.seed, ...parts)). */
  derive(...parts: SeedPart[]): SeededRandom {
    return new SeededRandom(deriveSeed(this.seed, ...parts));
  }
}

function isInt32(value: number): boolean {
  return Number.isInteger(value) && value >= INT32_MIN && value <= INT32_MAX;
}
