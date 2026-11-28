/**
 * Queued body work of the physics helpers (M02 contract §6.4): impulses (`applyImpulse`,
 * `explode`) and velocity replacements (`applyKnockback` on dynamic bodies), applied in call order
 * at the start of the next `physics.step`. Preallocated typed arrays grow only on bursts.
 *
 * @module
 */

import type { EntityId, Vec3 } from "@toyart/core";

/** 0: add an impulse (N·s); 1: replace the linear velocity (m/s). */
export type QueuedKind = 0 | 1;

/** A FIFO of (entity, kind, vector) entries. */
export class ImpulseQueue {
  count = 0;
  #entities = new Int32Array(16);
  #kinds = new Uint8Array(16);
  #values = new Float64Array(48);

  /** Append one entry. */
  push(entity: EntityId, kind: QueuedKind, vector: Readonly<Vec3>): void {
    if (this.count === this.#entities.length) this.#grow();
    const i = this.count++;
    this.#entities[i] = entity;
    this.#kinds[i] = kind;
    this.#values[i * 3] = vector.x;
    this.#values[i * 3 + 1] = vector.y;
    this.#values[i * 3 + 2] = vector.z;
  }

  entity(i: number): EntityId {
    return this.#entities[i] as EntityId;
  }

  kind(i: number): QueuedKind {
    return this.#kinds[i] as QueuedKind;
  }

  /** The vector of entry `i` into `out`. */
  vector(i: number, out: Vec3): Vec3 {
    out.x = this.#values[i * 3];
    out.y = this.#values[i * 3 + 1];
    out.z = this.#values[i * 3 + 2];
    return out;
  }

  clear(): void {
    this.count = 0;
  }

  #grow(): void {
    const size = this.#entities.length * 2;
    const entities = new Int32Array(size);
    entities.set(this.#entities);
    const kinds = new Uint8Array(size);
    kinds.set(this.#kinds);
    const values = new Float64Array(size * 3);
    values.set(this.#values);
    this.#entities = entities;
    this.#kinds = kinds;
    this.#values = values;
  }
}
