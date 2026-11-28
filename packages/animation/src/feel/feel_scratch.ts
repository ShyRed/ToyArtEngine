/**
 * Scratch holders for the allocation-free feel hot path (U11).
 *
 * They are class instances on purpose: measured on V8 (Deno 2.9), writing doubles into a
 * module-level object literal allocated a heap number per write, while the same writes into a
 * class instance's fields did not. Systems run synchronously, so one holder per use site is enough.
 *
 * @module
 */

/**
 * A shallow copy of `source` with a hidden class of its own (the same idea as core's
 * `vector_values.ts`): plain objects with the same keys share one hidden-class tree, which can
 * end up storing numbers boxed; a fresh constructor per copy starts a private tree. The copy keeps
 * `Object.prototype`, so it stays a plain object for equality, JSON and the inspector. Setup code
 * only (it creates a function per call).
 */
export function ownShape<T extends object>(source: T): T {
  const Holder = function () {} as unknown as new () => Record<string, unknown>;
  Holder.prototype = Object.prototype;
  const copy = new Holder();
  for (const key of Object.keys(source)) copy[key] = (source as Record<string, unknown>)[key];
  return copy as T;
}

/** A 1D spring state for core `springStep`. */
export class SpringScratch {
  value = 0;
  velocity = 0;
}

/** A 2D vector (`Vec2` shape). */
export class Vec2Scratch {
  x = 0;
  y = 0;
}

/** A 3D vector (`Vec3` shape). */
export class Vec3Scratch {
  x = 0;
  y = 0;
  z = 0;
}
