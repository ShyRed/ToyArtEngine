/**
 * Vectors and quaternions backed by a Float64Array, for physics state written every Tick (slot
 * bookkeeping, writeback scratch, the fake backend). Writing a fraction into a plain `{ x, y, z }`
 * object allocates a heap number once V8 has generalized the fields of that shared object shape
 * (any `{ x, y, z }` literal anywhere that ever held a non-number does it); typed-array storage
 * behind accessors never allocates (PERF-05).
 *
 * @module
 */

import type { Quat, Vec3 } from "@toyart/core";

/** A Vec3 whose components live in a Float64Array. */
export class FloatVec3 implements Vec3 {
  readonly #v = new Float64Array(3);

  constructor(x = 0, y = 0, z = 0) {
    this.#v[0] = x;
    this.#v[1] = y;
    this.#v[2] = z;
  }

  get x(): number {
    return this.#v[0];
  }
  set x(value: number) {
    this.#v[0] = value;
  }
  get y(): number {
    return this.#v[1];
  }
  set y(value: number) {
    this.#v[1] = value;
  }
  get z(): number {
    return this.#v[2];
  }
  set z(value: number) {
    this.#v[2] = value;
  }

  /** A plain copy (logs, assertions, JSON). */
  toJSON(): Vec3 {
    return { x: this.x, y: this.y, z: this.z };
  }
}

/** A Quat whose components live in a Float64Array (identity by default). */
export class FloatQuat implements Quat {
  readonly #q = new Float64Array(4);

  constructor(x = 0, y = 0, z = 0, w = 1) {
    this.#q[0] = x;
    this.#q[1] = y;
    this.#q[2] = z;
    this.#q[3] = w;
  }

  get x(): number {
    return this.#q[0];
  }
  set x(value: number) {
    this.#q[0] = value;
  }
  get y(): number {
    return this.#q[1];
  }
  set y(value: number) {
    this.#q[1] = value;
  }
  get z(): number {
    return this.#q[2];
  }
  set z(value: number) {
    this.#q[2] = value;
  }
  get w(): number {
    return this.#q[3];
  }
  set w(value: number) {
    this.#q[3] = value;
  }

  /** A plain copy (logs, assertions, JSON). */
  toJSON(): Quat {
    return { x: this.x, y: this.y, z: this.z, w: this.w };
  }
}
