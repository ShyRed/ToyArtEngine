/**
 * Preallocated per-type physics event buffers (M02 contract §4.8, §16.2), shared by the Rapier and
 * the fake backend. Backends append raw and synthesized events; `physics.step` sorts, caps and
 * emits them, then clears the buffers. Capacity grows by doubling when full, which happens at body
 * creation ({@link reserveEventCapacity}) or, rarely, on a burst of contacts, never in a steady
 * state.
 *
 * @module
 */

import type { ImpactBuffer, PairBuffer, PhysicsEventBuffers } from "../backend/physics_backend.ts";

/** Initial capacity of each buffer. */
export const INITIAL_EVENT_CAPACITY = 64;

/** Reason codes of exits in {@link PairBuffer.reason}. */
export const EXIT_REASON = Object.freeze({ left: 0, despawned: 1, disabled: 2 });

/** The exit reason names by code (payload values). */
export const EXIT_REASON_NAMES = Object.freeze(["left", "despawned", "disabled"] as const);

interface MutablePairBuffer {
  count: number;
  first: Int32Array;
  second: Int32Array;
  reason: Uint8Array;
}

interface MutableImpactBuffer extends MutablePairBuffer {
  force: Float64Array;
  direction: Float64Array;
}

function createPairBuffer(capacity: number): MutablePairBuffer {
  return {
    count: 0,
    first: new Int32Array(capacity),
    second: new Int32Array(capacity),
    reason: new Uint8Array(capacity),
  };
}

/** Five empty buffers of `capacity` entries each. */
export function createEventBuffers(capacity = INITIAL_EVENT_CAPACITY): PhysicsEventBuffers {
  const impact: MutableImpactBuffer = {
    ...createPairBuffer(capacity),
    force: new Float64Array(capacity),
    direction: new Float64Array(capacity * 3),
  };
  const buffers: PhysicsEventBuffers = {
    triggerEntered: createPairBuffer(capacity),
    triggerExited: createPairBuffer(capacity),
    contactStarted: createPairBuffer(capacity),
    contactEnded: createPairBuffer(capacity),
    contactImpact: impact,
    clear(): void {
      buffers.triggerEntered.count = 0;
      buffers.triggerExited.count = 0;
      buffers.contactStarted.count = 0;
      buffers.contactEnded.count = 0;
      buffers.contactImpact.count = 0;
    },
  };
  return buffers;
}

function grow(buffer: PairBuffer, capacity: number): void {
  const b = buffer as MutablePairBuffer;
  if (b.first.length >= capacity) return;
  let size = b.first.length;
  while (size < capacity) size *= 2;
  const first = new Int32Array(size);
  first.set(b.first);
  const second = new Int32Array(size);
  second.set(b.second);
  const reason = new Uint8Array(size);
  reason.set(b.reason);
  b.first = first;
  b.second = second;
  b.reason = reason;
  const impact = buffer as Partial<MutableImpactBuffer>;
  if (impact.force !== undefined && impact.direction !== undefined) {
    const force = new Float64Array(size);
    force.set(impact.force);
    const direction = new Float64Array(size * 3);
    direction.set(impact.direction);
    impact.force = force;
    impact.direction = direction;
  }
}

/** Make every buffer hold at least `capacity` entries (called at body creation). */
export function reserveEventCapacity(buffers: PhysicsEventBuffers, capacity: number): void {
  grow(buffers.triggerEntered, capacity);
  grow(buffers.triggerExited, capacity);
  grow(buffers.contactStarted, capacity);
  grow(buffers.contactEnded, capacity);
  grow(buffers.contactImpact, capacity);
}

/** Append one pair (an enter, or an exit with its reason code). */
export function pushPair(buffer: PairBuffer, first: number, second: number, reason = 0): void {
  if (buffer.count >= buffer.first.length) grow(buffer, buffer.count + 1);
  const i = buffer.count;
  buffer.first[i] = first;
  buffer.second[i] = second;
  buffer.reason[i] = reason;
  buffer.count = i + 1;
}

/**
 * Remove a not yet delivered entry for the pair (swap with the last entry; delivery sorts anyway).
 * Returns false when the buffer holds none. Scans the buffer, which is empty in a steady state.
 */
export function removePendingPair(buffer: PairBuffer, first: number, second: number): boolean {
  for (let i = buffer.count - 1; i >= 0; i--) {
    if (buffer.first[i] !== first || buffer.second[i] !== second) continue;
    const last = buffer.count - 1;
    buffer.first[i] = buffer.first[last];
    buffer.second[i] = buffer.second[last];
    buffer.reason[i] = buffer.reason[last];
    buffer.count = last;
    return true;
  }
  return false;
}

/** Append one impact (a < b, force magnitude, unit direction from a toward b). */
export function pushImpact(
  buffer: ImpactBuffer,
  a: number,
  b: number,
  force: number,
  dx: number,
  dy: number,
  dz: number,
): void {
  if (buffer.count >= buffer.first.length) grow(buffer, buffer.count + 1);
  const i = buffer.count;
  buffer.first[i] = a;
  buffer.second[i] = b;
  buffer.reason[i] = 0;
  buffer.force[i] = force;
  buffer.direction[i * 3] = dx;
  buffer.direction[i * 3 + 1] = dy;
  buffer.direction[i * 3 + 2] = dz;
  buffer.count = i + 1;
}
