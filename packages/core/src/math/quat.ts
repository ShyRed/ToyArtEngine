/**
 * Quaternion helpers (CORE-09). Plain objects, out-parameter first, return `out`; nothing allocates
 * except `identity`. `out` may be the same object as an input.
 *
 * @module
 */

import type { Quat, Vec3 } from "../ecs/schema.ts";

const DEG_TO_RAD = Math.PI / 180;

/** Yaw convention: rotation about +Y; at yaw 0 an Entity faces -Z; positive yaw turns toward -X (counterclockwise seen from above). */
export const quat: {
  identity(): Quat;
  setIdentity(out: Quat): Quat;
  /** Pure rotation about +Y by `radians`. */
  fromYaw(out: Quat, radians: number): Quat;
  /** Yaw of the facing direction (-Z rotated by q), in (-PI, PI]. */
  yawOf(q: Readonly<Quat>): number;
  /** Euler angles in degrees, XYZ order (the same as three.js `Euler` order "XYZ"). */
  fromEulerDeg(out: Quat, xDeg: number, yDeg: number, zDeg: number): Quat;
  /** a * b: rotates by b first, then by a. */
  multiply(out: Quat, a: Readonly<Quat>, b: Readonly<Quat>): Quat;
  /** Spherical interpolation along the shorter arc. */
  slerp(out: Quat, a: Readonly<Quat>, b: Readonly<Quat>, t: number): Quat;
  /** Inverse of a unit quaternion. */
  conjugate(out: Quat, q: Readonly<Quat>): Quat;
  /** Unit length; identity for a zero quaternion. */
  normalize(out: Quat, q: Readonly<Quat>): Quat;
  /** Rotation of `radians` about the unit `axis`. */
  fromAxisAngle(out: Quat, axis: Readonly<Vec3>, radians: number): Quat;
} = {
  identity: () => ({ x: 0, y: 0, z: 0, w: 1 }),
  setIdentity: (out) => setQuat(out, 0, 0, 0, 1),
  fromYaw: (out, radians) => setQuat(out, 0, Math.sin(radians / 2), 0, Math.cos(radians / 2)),
  yawOf: (q) => Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)),
  fromEulerDeg(out, xDeg, yDeg, zDeg) {
    const hx = xDeg * DEG_TO_RAD / 2;
    const hy = yDeg * DEG_TO_RAD / 2;
    const hz = zDeg * DEG_TO_RAD / 2;
    const c1 = Math.cos(hx), s1 = Math.sin(hx);
    const c2 = Math.cos(hy), s2 = Math.sin(hy);
    const c3 = Math.cos(hz), s3 = Math.sin(hz);
    return setQuat(
      out,
      s1 * c2 * c3 + c1 * s2 * s3,
      c1 * s2 * c3 - s1 * c2 * s3,
      c1 * c2 * s3 + s1 * s2 * c3,
      c1 * c2 * c3 - s1 * s2 * s3,
    );
  },
  multiply(out, a, b) {
    return setQuat(
      out,
      a.x * b.w + a.w * b.x + a.y * b.z - a.z * b.y,
      a.y * b.w + a.w * b.y + a.z * b.x - a.x * b.z,
      a.z * b.w + a.w * b.z + a.x * b.y - a.y * b.x,
      a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    );
  },
  slerp(out, a, b, t) {
    let bx = b.x, by = b.y, bz = b.z, bw = b.w;
    let cosHalf = a.x * bx + a.y * by + a.z * bz + a.w * bw;
    if (cosHalf < 0) {
      // Take the shorter arc: q and -q are the same rotation.
      bx = -bx;
      by = -by;
      bz = -bz;
      bw = -bw;
      cosHalf = -cosHalf;
    }
    let wa: number, wb: number;
    if (cosHalf > 0.9995) {
      // Nearly identical: normalized lerp avoids dividing by sin(~0).
      wa = 1 - t;
      wb = t;
    } else {
      const half = Math.acos(cosHalf);
      const sinHalf = Math.sin(half);
      wa = Math.sin((1 - t) * half) / sinHalf;
      wb = Math.sin(t * half) / sinHalf;
    }
    const x = a.x * wa + bx * wb;
    const y = a.y * wa + by * wb;
    const z = a.z * wa + bz * wb;
    const w = a.w * wa + bw * wb;
    const length = Math.sqrt(x * x + y * y + z * z + w * w);
    return setQuat(out, x / length, y / length, z / length, w / length);
  },
  conjugate: (out, q) => setQuat(out, -q.x, -q.y, -q.z, q.w),
  normalize(out, q) {
    const length = Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
    if (!(length > 0) || !Number.isFinite(length)) return setQuat(out, 0, 0, 0, 1);
    return setQuat(out, q.x / length, q.y / length, q.z / length, q.w / length);
  },
  fromAxisAngle(out, axis, radians) {
    const s = Math.sin(radians / 2);
    return setQuat(out, axis.x * s, axis.y * s, axis.z * s, Math.cos(radians / 2));
  },
};

function setQuat(out: Quat, x: number, y: number, z: number, w: number): Quat {
  out.x = x;
  out.y = y;
  out.z = z;
  out.w = w;
  return out;
}
