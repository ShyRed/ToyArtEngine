/**
 * The particle spawn generator (REN-15, U11): core's xoshiro128** with its state in a `Uint32Array`,
 * bit-identical to `SeededRandom` (tested), but allocation-free.
 *
 * The contract seeds every burst with `new SeededRandom(deriveSeed(seed || tickSeed, preset))`.
 * `SeededRandom` keeps its state words in object fields, and V8 boxes a uint32 above the small-integer
 * range in such a field, so every draw would allocate on the particle hot path (measured by
 * `particle_spawn_alloc_test.ts`). `ParticleRandom.reseed(seed)` starts exactly where
 * `new SeededRandom(seed)` starts, and `float`, `range` and `int` return the same numbers.
 *
 * The hot path draws with `fill`, which writes floats straight into a `Float64Array`: a double
 * returned from a call V8 does not inline is boxed too, so the spawn code never takes a draw as a
 * return value.
 *
 * @module
 */

/** The integer draw burst counts need; `SeededRandom` and {@link ParticleRandom} both provide it. */
export interface SpawnRandom {
  /** Integer in [min, max], both inclusive (int32 bounds), unbiased. */
  int(min: number, max: number): number;
}

/** The golden-ratio increment of the core seeding sequence. */
const SEED_INCREMENT = 0x9e3779b9;
const TWO_POW_32 = 4294967296;

/** xoshiro128** with typed-array state (see the module doc). */
export class ParticleRandom implements SpawnRandom {
  readonly #state = new Uint32Array(4);
  /** The Seed of {@link ParticleRandom.reseed}, so both entry points share one typed-array path. */
  readonly #seed = new Uint32Array(1);
  /** The last raw draw (written by #step, so no call returns a large uint32). */
  readonly #draw = new Uint32Array(1);

  constructor(seed = 0) {
    this.reseed(seed);
  }

  /** Resets to the state `new SeededRandom(seed)` starts with. */
  reseed(seed: number): this {
    this.#seed[0] = seed >>> 0;
    return this.reseedFrom(this.#seed);
  }

  /**
   * Like {@link ParticleRandom.reseed} with the Seed in `source[0]`: hot paths keep Seeds in typed
   * arrays so a large uint32 is never boxed by a call (`particle_seeds.ts`).
   */
  reseedFrom(source: Readonly<Uint32Array>): this {
    // The Seed is read here, not passed on: a uint32 argument to a call V8 does not inline is boxed.
    let x = source[0];
    for (let index = 0; index < 4; index++) {
      x = (x + SEED_INCREMENT) >>> 0;
      this.#state[index] = fmix32(x);
    }
    return this;
  }

  /** Next raw uint32 (the same sequence as `SeededRandom.nextUint32`). */
  nextUint32(): number {
    this.#step();
    return this.#draw[0];
  }

  /** [0, 1): nextUint32() / 2^32. */
  float(): number {
    this.#step();
    return this.#draw[0] / TWO_POW_32;
  }

  /** Writes the next `count` float() draws into `out[0..count)` (allocation-free). */
  fill(out: Float64Array, count: number): void {
    for (let index = 0; index < count; index++) {
      this.#step();
      out[index] = this.#draw[0] / TWO_POW_32;
    }
  }

  /** [min, max): min + float() · (max − min). */
  range(min: number, max: number): number {
    return min + this.float() * (max - min);
  }

  /** Integer in [min, max] by rejection, like `SeededRandom.int` (bounds are trusted here). */
  int(min: number, max: number): number {
    const n = max - min + 1;
    const limit = TWO_POW_32 - (TWO_POW_32 % n);
    this.#step();
    while (this.#draw[0] >= limit) this.#step();
    return min + (this.#draw[0] % n);
  }

  /** One xoshiro128** step; the result goes to #draw. */
  #step(): void {
    const s = this.#state;
    this.#draw[0] = Math.imul(rotl32(Math.imul(s[1], 5) >>> 0, 7), 9);
    const t = (s[1] << 9) >>> 0;
    s[2] ^= s[0];
    s[3] ^= s[1];
    s[1] ^= s[2];
    s[0] ^= s[3];
    s[2] ^= t;
    s[3] = rotl32(s[3], 11);
  }
}

/** 32-bit rotate left, unsigned. */
function rotl32(x: number, k: number): number {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

/** MurmurHash3's finalizer (the same as core's). */
function fmix32(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}
