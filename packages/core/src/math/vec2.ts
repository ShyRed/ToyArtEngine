/**
 * 2D vector helpers (CORE-09). Plain objects, out-parameter first, return `out`; nothing allocates
 * except `create`. `out` may be the same object as an input.
 *
 * @module
 */

import type { Vec2 } from "../ecs/schema.ts";

/** Vec2 helpers. */
export const vec2: {
  create(x?: number, y?: number): Vec2;
  set(out: Vec2, x: number, y: number): Vec2;
  copy(out: Vec2, a: Readonly<Vec2>): Vec2;
  add(out: Vec2, a: Readonly<Vec2>, b: Readonly<Vec2>): Vec2;
  scale(out: Vec2, a: Readonly<Vec2>, s: number): Vec2;
  length(a: Readonly<Vec2>): number;
  /** Unit vector in the direction of `a`; the zero vector stays zero. */
  normalize(out: Vec2, a: Readonly<Vec2>): Vec2;
  /** `a` shortened to length `max` if it is longer. */
  clampLength(out: Vec2, a: Readonly<Vec2>, max: number): Vec2;
} = {
  create: (x = 0, y = 0) => ({ x, y }),
  set(out, x, y) {
    out.x = x;
    out.y = y;
    return out;
  },
  copy: (out, a) => vec2.set(out, a.x, a.y),
  add: (out, a, b) => vec2.set(out, a.x + b.x, a.y + b.y),
  scale: (out, a, s) => vec2.set(out, a.x * s, a.y * s),
  length: (a) => Math.sqrt(a.x * a.x + a.y * a.y),
  normalize(out, a) {
    const length = vec2.length(a);
    return length === 0 ? vec2.set(out, 0, 0) : vec2.scale(out, a, 1 / length);
  },
  clampLength(out, a, max) {
    const length = vec2.length(a);
    return length > max ? vec2.scale(out, a, max / length) : vec2.copy(out, a);
  },
};
