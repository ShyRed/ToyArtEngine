/**
 * Reusable vectors for the kit's per-Tick math. A `{ x, y, z }` literal shares V8's one hidden-class
 * tree for those keys with every other such literal in the program; once anything stores a
 * non-number there, every fractional write into any of them allocates a heap number (see
 * `packages/core/src/ecs/vector_values.ts`). Instances of this class get a tree of their own, so
 * writes stay allocation-free (PERF-05). They are plain-looking `{ x, y, z }` objects otherwise.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";

/**
 * A Vec3 with a hidden-class tree of its own (numbers only). The fields are `declare`d: a class
 * field would first be defined as `undefined`, which makes V8 store every number boxed.
 */
class ScratchVec3 implements Vec3 {
  declare x: number;
  declare y: number;
  declare z: number;

  constructor(x: number, y: number, z: number) {
    this.x = x;
    this.y = y;
    this.z = z;
  }
}

/** A vector whose fractional writes never allocate; use it for reused scratch and cached points. */
export function scratchVec3(x = 0, y = 0, z = 0): Vec3 {
  return new ScratchVec3(x, y, z);
}
