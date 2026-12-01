/**
 * The per-Remote-Copy interpolation buffer (M09 contract §10.7, NET-13): a ring of the last
 * {@link INTERPOLATION_BUFFER_SIZE} states (server time, position, rotation, velocity), sampled
 * at the render time. Between two samples: position lerp, rotation slerp. Past the newest sample:
 * extrapolation by its velocity up to a limit, then hold. Before the oldest: hold the oldest.
 *
 * Allocation-free after construction: states live in typed arrays.
 *
 * @module
 */

import { type Quat, quat, type Vec3 } from "@toyart/core";
import { INTERPOLATION_BUFFER_SIZE } from "./replication_types.ts";

const scratchA: Quat = { x: 0, y: 0, z: 0, w: 1 };
const scratchB: Quat = { x: 0, y: 0, z: 0, w: 1 };

/** A ring buffer of timed states with interpolation and capped extrapolation. */
export class InterpolationBuffer {
  readonly #capacity: number;
  readonly #times: Float64Array;
  readonly #positions: Float64Array;
  readonly #rotations: Float64Array;
  readonly #velocities: Float64Array;
  /** Slot of the oldest state. */
  #start = 0;
  #count = 0;

  constructor(capacity: number = INTERPOLATION_BUFFER_SIZE) {
    this.#capacity = capacity;
    this.#times = new Float64Array(capacity);
    this.#positions = new Float64Array(capacity * 3);
    this.#rotations = new Float64Array(capacity * 4);
    this.#velocities = new Float64Array(capacity * 3);
  }

  /** States held. */
  get size(): number {
    return this.#count;
  }

  /** Server time of the newest state, or NaN when empty. */
  get newestTimeMs(): number {
    return this.#count === 0 ? NaN : this.#times[this.#slot(this.#count - 1)];
  }

  /** Forgets every state. */
  clear(): void {
    this.#start = 0;
    this.#count = 0;
  }

  /**
   * Appends a state. An older time than the newest is ignored, an equal time replaces the newest.
   * When the newest state is more than `holdGapMs` older (the Entity stood still and the server
   * sent no transform), a copy of it at `timeMs − holdGapMs` with zero velocity is appended first,
   * so the motion starts when it really started instead of being spread over the idle gap.
   */
  push(
    timeMs: number,
    position: Readonly<Vec3>,
    rotation: Readonly<Quat>,
    velocity: Readonly<Vec3>,
    holdGapMs = Infinity,
  ): void {
    if (this.#count > 0) {
      const newest = this.#slot(this.#count - 1);
      const newestTime = this.#times[newest];
      if (timeMs < newestTime) return;
      if (timeMs === newestTime) {
        this.#write(newest, timeMs, position, rotation, velocity);
        return;
      }
      if (timeMs - newestTime > holdGapMs) {
        const slot = this.#append();
        this.#times[slot] = timeMs - holdGapMs;
        this.#copySlot(newest, slot);
      }
    }
    this.#write(this.#append(), timeMs, position, rotation, velocity);
  }

  /**
   * The state at `timeMs` into `outPosition` and `outRotation`. Returns false (outputs untouched)
   * when the buffer is empty.
   */
  sample(
    timeMs: number,
    extrapolationLimitMs: number,
    outPosition: Vec3,
    outRotation: Quat,
  ): boolean {
    const count = this.#count;
    if (count === 0) return false;
    const oldest = this.#slot(0);
    if (timeMs <= this.#times[oldest]) {
      this.#readPose(oldest, outPosition, outRotation);
      return true;
    }
    const newest = this.#slot(count - 1);
    const newestTime = this.#times[newest];
    if (timeMs >= newestTime) {
      const ahead = Math.min(timeMs - newestTime, Math.max(0, extrapolationLimitMs)) / 1000;
      this.#readPose(newest, outPosition, outRotation);
      const v = newest * 3;
      outPosition.x += this.#velocities[v] * ahead;
      outPosition.y += this.#velocities[v + 1] * ahead;
      outPosition.z += this.#velocities[v + 2] * ahead;
      return true;
    }
    // Newest-first search: the render time is usually near the newest states.
    for (let i = count - 2; i >= 0; i--) {
      const from = this.#slot(i);
      const fromTime = this.#times[from];
      if (fromTime > timeMs) continue;
      const to = this.#slot(i + 1);
      const span = this.#times[to] - fromTime;
      const t = span > 0 ? (timeMs - fromTime) / span : 1;
      this.#lerp(from, to, t, outPosition, outRotation);
      return true;
    }
    this.#readPose(oldest, outPosition, outRotation);
    return true;
  }

  #slot(index: number): number {
    return (this.#start + index) % this.#capacity;
  }

  /** Slot for one more state; drops the oldest when full. */
  #append(): number {
    if (this.#count === this.#capacity) {
      this.#start = (this.#start + 1) % this.#capacity;
      this.#count -= 1;
    }
    this.#count += 1;
    return this.#slot(this.#count - 1);
  }

  #write(
    slot: number,
    timeMs: number,
    position: Readonly<Vec3>,
    rotation: Readonly<Quat>,
    velocity: Readonly<Vec3>,
  ): void {
    this.#times[slot] = timeMs;
    const p = slot * 3;
    this.#positions[p] = position.x;
    this.#positions[p + 1] = position.y;
    this.#positions[p + 2] = position.z;
    this.#velocities[p] = velocity.x;
    this.#velocities[p + 1] = velocity.y;
    this.#velocities[p + 2] = velocity.z;
    const r = slot * 4;
    this.#rotations[r] = rotation.x;
    this.#rotations[r + 1] = rotation.y;
    this.#rotations[r + 2] = rotation.z;
    this.#rotations[r + 3] = rotation.w;
  }

  /** Copies the pose of `from` into `to` with zero velocity (time already set). */
  #copySlot(from: number, to: number): void {
    for (let i = 0; i < 3; i++) {
      this.#positions[to * 3 + i] = this.#positions[from * 3 + i];
      this.#velocities[to * 3 + i] = 0;
    }
    for (let i = 0; i < 4; i++) this.#rotations[to * 4 + i] = this.#rotations[from * 4 + i];
  }

  #readPose(slot: number, outPosition: Vec3, outRotation: Quat): void {
    const p = slot * 3;
    outPosition.x = this.#positions[p];
    outPosition.y = this.#positions[p + 1];
    outPosition.z = this.#positions[p + 2];
    this.#readRotation(slot, outRotation);
  }

  #lerp(from: number, to: number, t: number, outPosition: Vec3, outRotation: Quat): void {
    const a = from * 3;
    const b = to * 3;
    outPosition.x = this.#positions[a] + (this.#positions[b] - this.#positions[a]) * t;
    outPosition.y = this.#positions[a + 1] + (this.#positions[b + 1] - this.#positions[a + 1]) * t;
    outPosition.z = this.#positions[a + 2] + (this.#positions[b + 2] - this.#positions[a + 2]) * t;
    this.#readRotation(from, scratchA);
    this.#readRotation(to, scratchB);
    quat.slerp(outRotation, scratchA, scratchB, t);
  }

  #readRotation(slot: number, out: Quat): void {
    const r = slot * 4;
    out.x = this.#rotations[r];
    out.y = this.#rotations[r + 1];
    out.z = this.#rotations[r + 2];
    out.w = this.#rotations[r + 3];
  }
}
