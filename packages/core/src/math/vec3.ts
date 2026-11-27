/**
 * 3D vector helpers (CORE-09). Plain objects, out-parameter first, return `out`; nothing allocates
 * except `create`. A `THREE.Vector3` is structurally a Vec3, so these also work on render state.
 * `out` may be the same object as an input.
 *
 * @module
 */

import type { Quat, Vec3 } from "../ecs/schema.ts";

/** Default tolerance of {@link vec3}.equals. */
const DEFAULT_EPSILON = 1e-9;

/** Vec3 helpers. */
export const vec3: {
  create(x?: number, y?: number, z?: number): Vec3;
  set(out: Vec3, x: number, y: number, z: number): Vec3;
  copy(out: Vec3, a: Readonly<Vec3>): Vec3;
  add(out: Vec3, a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3;
  sub(out: Vec3, a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3;
  scale(out: Vec3, a: Readonly<Vec3>, s: number): Vec3;
  addScaled(out: Vec3, a: Readonly<Vec3>, b: Readonly<Vec3>, s: number): Vec3;
  lerp(out: Vec3, a: Readonly<Vec3>, b: Readonly<Vec3>, t: number): Vec3;
  length(a: Readonly<Vec3>): number;
  distance(a: Readonly<Vec3>, b: Readonly<Vec3>): number;
  /** Distance on the ground plane (ignores y). */
  distanceXZ(a: Readonly<Vec3>, b: Readonly<Vec3>): number;
  /** Unit vector in the direction of `a`; the zero vector stays zero. */
  normalize(out: Vec3, a: Readonly<Vec3>): Vec3;
  dot(a: Readonly<Vec3>, b: Readonly<Vec3>): number;
  cross(out: Vec3, a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3;
  /** `v` rotated by the unit quaternion `q`. */
  applyQuat(out: Vec3, v: Readonly<Vec3>, q: Readonly<Quat>): Vec3;
  /** Component-wise equality within `epsilon` (default 1e-9). */
  equals(a: Readonly<Vec3>, b: Readonly<Vec3>, epsilon?: number): boolean;
} = {
  create: (x = 0, y = 0, z = 0) => ({ x, y, z }),
  set(out, x, y, z) {
    out.x = x;
    out.y = y;
    out.z = z;
    return out;
  },
  copy: (out, a) => vec3.set(out, a.x, a.y, a.z),
  add: (out, a, b) => vec3.set(out, a.x + b.x, a.y + b.y, a.z + b.z),
  sub: (out, a, b) => vec3.set(out, a.x - b.x, a.y - b.y, a.z - b.z),
  scale: (out, a, s) => vec3.set(out, a.x * s, a.y * s, a.z * s),
  addScaled: (out, a, b, s) => vec3.set(out, a.x + b.x * s, a.y + b.y * s, a.z + b.z * s),
  lerp: (out, a, b, t) =>
    vec3.set(out, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t),
  length: (a) => Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z),
  distance(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const dz = a.z - b.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  },
  distanceXZ(a, b) {
    const dx = a.x - b.x;
    const dz = a.z - b.z;
    return Math.sqrt(dx * dx + dz * dz);
  },
  normalize(out, a) {
    const length = vec3.length(a);
    return length === 0 ? vec3.set(out, 0, 0, 0) : vec3.scale(out, a, 1 / length);
  },
  dot: (a, b) => a.x * b.x + a.y * b.y + a.z * b.z,
  cross: (out, a, b) =>
    vec3.set(out, a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x),
  applyQuat(out, v, q) {
    // t = 2 * cross(q.xyz, v); v' = v + w * t + cross(q.xyz, t)
    const tx = 2 * (q.y * v.z - q.z * v.y);
    const ty = 2 * (q.z * v.x - q.x * v.z);
    const tz = 2 * (q.x * v.y - q.y * v.x);
    return vec3.set(
      out,
      v.x + q.w * tx + (q.y * tz - q.z * ty),
      v.y + q.w * ty + (q.z * tx - q.x * tz),
      v.z + q.w * tz + (q.x * ty - q.y * tx),
    );
  },
  equals: (a, b, epsilon = DEFAULT_EPSILON) =>
    Math.abs(a.x - b.x) <= epsilon && Math.abs(a.y - b.y) <= epsilon &&
    Math.abs(a.z - b.z) <= epsilon,
};
