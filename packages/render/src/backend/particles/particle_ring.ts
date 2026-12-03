/**
 * The particle ring buffer (REN-15, M03 contract §9.3): spawn records in one flat, interleaved
 * instanced array. Pure (no three.js), allocation-free after construction.
 *
 * Records are written at the write cursor, which wraps at `capacity`, so the oldest record is
 * overwritten first. `count` is the **high-water mark**: instanced draws cover `[0, count)`. Once
 * the ring wraps, live records are not contiguous; dead slots in that range collapse in the vertex
 * stage (scale 0 outside `[0, life]`), so the CPU never compacts or clears.
 *
 * Every record is {@link PARTICLE_RECORD_STRIDE} floats in {@link ParticleRing.data}; the named
 * attributes the vertex stage reads (`particle_vertex.ts`) are views into it at these offsets:
 *
 * | attribute (offset)      | x            | y          | z           | w          |
 * | ----------------------- | ------------ | ---------- | ----------- | ---------- |
 * | `particleStart` (0)     | position x   | position y | position z  | birth (s)  |
 * | `particleVelocity` (4)  | velocity x   | velocity y | velocity z  | life (s)   |
 * | `particleMotion` (8)    | accelY       | drag       | orbitRadius | orbitOmega |
 * | `particleShape` (12)    | sizeStart    | sizeEnd    | spin        | seed       |
 * | `particleColor` (16)    | linear red   | green      | blue        |            |
 * | `particleGlow` (19)     | twinkle      |            |             |            |
 *
 * One interleaved array means one GPU vertex buffer for all six attributes. WebGPU allows only 8
 * vertex buffers per pipeline, and the particle meshes already use position, normal and (on
 * `medium`/`high`, where the instance matrices outgrow a uniform buffer) the instance matrices;
 * six separate attribute buffers exceeded the limit on real WebGPU.
 *
 * @module
 */

import type { ParticleSpawnRecord } from "../../particles/particle_spawn.ts";

/** Floats per spawn record in {@link ParticleRing.data}. */
export const PARTICLE_RECORD_STRIDE = 20;

/** Attribute names, item sizes and float offsets inside a record (see the module doc). */
export const PARTICLE_ATTRIBUTES = {
  start: { name: "particleStart", itemSize: 4, offset: 0 },
  velocity: { name: "particleVelocity", itemSize: 4, offset: 4 },
  motion: { name: "particleMotion", itemSize: 4, offset: 8 },
  shape: { name: "particleShape", itemSize: 4, offset: 12 },
  color: { name: "particleColor", itemSize: 3, offset: 16 },
  glow: { name: "particleGlow", itemSize: 1, offset: 19 },
} as const;

/** Which attribute of a record. */
export type ParticleAttributeKey = keyof typeof PARTICLE_ATTRIBUTES;

const BIRTH = PARTICLE_ATTRIBUTES.start.offset + 3;
const LIFE = PARTICLE_ATTRIBUTES.velocity.offset + 3;

/** A ring of particle spawn records (see the module doc). */
export class ParticleRing {
  readonly capacity: number;
  /** `capacity` records of {@link PARTICLE_RECORD_STRIDE} floats each. */
  readonly data: Float32Array;
  #next = 0;
  #highWater = 0;
  #dirtyFirst = 0;
  #dirtyCount = 0;
  /** Tick time of the writes that follow (set once per Frame); a write over a record still alive
   *  at `now` counts as an overflow. */
  now = 0;

  constructor(capacity: number) {
    this.capacity = Math.max(1, Math.floor(capacity));
    this.data = new Float32Array(this.capacity * PARTICLE_RECORD_STRIDE);
  }

  /** The high-water mark: instances to draw. */
  get count(): number {
    return this.#highWater;
  }

  /** First slot written since the last {@link ParticleRing.clearDirty}. */
  get dirtyFirst(): number {
    return this.#dirtyFirst;
  }

  /** Slots written since the last {@link ParticleRing.clearDirty} (at most `capacity`). */
  get dirtyCount(): number {
    return this.#dirtyCount;
  }

  /** One component (0 = x … 3 = w) of an attribute of the record in `slot` (tests, diagnostics). */
  read(slot: number, key: ParticleAttributeKey, component = 0): number {
    return this.data[slot * PARTICLE_RECORD_STRIDE + PARTICLE_ATTRIBUTES[key].offset + component];
  }

  /**
   * Writes one record with its linear color (`color[0..2]`) at the cursor. Returns true when it
   * overwrote a particle still alive at {@link ParticleRing.now} (the capacity was exceeded, TAE2011).
   */
  write(record: Readonly<ParticleSpawnRecord>, rgb: Readonly<Float32Array>): boolean {
    const slot = this.#next;
    const data = this.data;
    const base = slot * PARTICLE_RECORD_STRIDE;
    const overwrote = slot < this.#highWater && this.now - data[base + BIRTH] <= data[base + LIFE];
    data[base] = record.x;
    data[base + 1] = record.y;
    data[base + 2] = record.z;
    data[base + 3] = record.birth;
    data[base + 4] = record.vx;
    data[base + 5] = record.vy;
    data[base + 6] = record.vz;
    data[base + 7] = record.life;
    data[base + 8] = record.accelY;
    data[base + 9] = record.drag;
    data[base + 10] = record.orbitRadius;
    data[base + 11] = record.orbitOmega;
    data[base + 12] = record.sizeStart;
    data[base + 13] = record.sizeEnd;
    data[base + 14] = record.spin;
    data[base + 15] = record.seed;
    data[base + 16] = rgb[0];
    data[base + 17] = rgb[1];
    data[base + 18] = rgb[2];
    data[base + 19] = record.twinkle;
    if (this.#dirtyCount === 0) this.#dirtyFirst = slot;
    this.#dirtyCount = Math.min(this.capacity, this.#dirtyCount + 1);
    this.#next = (slot + 1) % this.capacity;
    if (slot >= this.#highWater) this.#highWater = slot + 1;
    return overwrote;
  }

  /**
   * Floating Origin Recenter (M13 §6.3, REN-07): moves every record's start position by `delta`
   * (old origin − new origin), so records stay in render space, and marks them for upload.
   */
  shift(dx: number, dy: number, dz: number): void {
    const data = this.data;
    for (let slot = 0; slot < this.#highWater; slot++) {
      const base = slot * PARTICLE_RECORD_STRIDE;
      data[base] += dx;
      data[base + 1] += dy;
      data[base + 2] += dz;
    }
    if (this.#highWater === 0) return;
    this.#dirtyFirst = 0;
    this.#dirtyCount = this.#highWater;
  }

  /** Marks the written slots as uploaded. */
  clearDirty(): void {
    this.#dirtyCount = 0;
  }

  /** Records alive at `now` (tests and diagnostics; O(count)). */
  liveCount(now: number): number {
    const data = this.data;
    let live = 0;
    for (let slot = 0; slot < this.#highWater; slot++) {
      const base = slot * PARTICLE_RECORD_STRIDE;
      const age = now - data[base + BIRTH];
      if (age >= 0 && age <= data[base + LIFE]) live++;
    }
    return live;
  }
}
