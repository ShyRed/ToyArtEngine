/**
 * Component values of `vec2`, `vec3` and `quat` fields (CORE-02), built so that writing a fraction
 * into them never allocates (PERF-05).
 *
 * V8 gives every object literal with the same keys in the same order one shared hidden-class tree,
 * and the same holds for objects built from `{}` one key at a time. Once any object in that tree
 * stores a non-number under `x` (a `{ x: false, y: false, z: false }` axis-flag set, a
 * `field.object({ x: field.boolean(), ... })` schema, a Game Developer's own `{ x, y, z }` of
 * strings), V8 stores the field as a generic value for the whole tree, and every later fractional
 * write into a `transform.position` or a `rigidBody.velocity` allocates a heap number.
 *
 * Objects built with `new` get the constructor's own hidden-class tree, which no literal shares.
 * The constructors below keep `Object.prototype` as the prototype, so their values stay plain
 * objects for everything else: `Object.keys`, JSON, `structuredClone`, deep equality and the
 * inspector see exactly `{ x, y, z }`. Callers use them for all-number values only: a string stored once would generalize the
 * private tree as well.
 *
 * Internal module (used by `create_field_values.ts`).
 *
 * @module
 */

import type { Quat, Vec2, Vec3 } from "./schema.ts";

/** A constructor of plain vector objects (see the module doc). */
interface PlainVectorConstructor<T, A extends readonly number[]> {
  new (...components: A): T;
}

/** Builds `{ x, y }` with a hidden-class tree of its own. */
const Vec2Value = function (this: Vec2, x: number, y: number) {
  this.x = x;
  this.y = y;
} as unknown as PlainVectorConstructor<Vec2, [number, number]>;
Vec2Value.prototype = Object.prototype;

/** Builds `{ x, y, z }` with a hidden-class tree of its own. */
const Vec3Value = function (this: Vec3, x: number, y: number, z: number) {
  this.x = x;
  this.y = y;
  this.z = z;
} as unknown as PlainVectorConstructor<Vec3, [number, number, number]>;
Vec3Value.prototype = Object.prototype;

/** Builds `{ x, y, z, w }` with a hidden-class tree of its own. */
const QuatValue = function (this: Quat, x: number, y: number, z: number, w: number) {
  this.x = x;
  this.y = y;
  this.z = z;
  this.w = w;
} as unknown as PlainVectorConstructor<Quat, [number, number, number, number]>;
QuatValue.prototype = Object.prototype;

/** A plain `{ x, y }` Component value whose fractional writes do not allocate. */
export function vec2Value(x: number, y: number): Vec2 {
  return new Vec2Value(x, y);
}

/** A plain `{ x, y, z }` Component value whose fractional writes do not allocate. */
export function vec3Value(x: number, y: number, z: number): Vec3 {
  return new Vec3Value(x, y, z);
}

/** A plain `{ x, y, z, w }` Component value whose fractional writes do not allocate. */
export function quatValue(x: number, y: number, z: number, w: number): Quat {
  return new QuatValue(x, y, z, w);
}
