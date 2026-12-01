/**
 * Quantization of replicated transforms (M09 contract §6, NET-10, ADR 0071), bit-identical to
 * `ToyArtEngine.Protocol.Quantization` (shared vectors: `schemas/fixtures/net-quantization.json`).
 *
 * - Position: Chunk Key (`floor(x / size)`, `floor(z / size)`) plus Chunk-local millimetres for
 *   x and z, absolute millimetres for y; int32, clamped.
 * - Rotation: smallest-three, 10 bits per component, the dropped component's index in the top
 *   two bits of a uint32.
 * - Velocity: millimetres per second per axis, clamped to int32.
 *
 * Rounding is half away from zero on both sides (`Math.round` is not, so it is not used directly).
 *
 * @module
 */

import type { Quat, Vec3 } from "@toyart/core";
import type { NetTransform, NetVector } from "../generated/protocol.g.ts";

/** One position unit on the wire: a millimetre. */
export const POSITION_UNIT_M = 0.001;
/** Bits per quantized rotation component. */
export const ROTATION_BITS = 10;

const UNITS_PER_METRE = 1000;
const INT32_MIN = -2147483648;
const INT32_MAX = 2147483647;
const ROTATION_MAX = (1 << ROTATION_BITS) - 1;
/** √2, spelled out so TS and C# use the same double. */
const SQRT2 = 1.4142135623730951;

/** Rounds half away from zero; never returns −0. */
function roundHalfAway(value: number): number {
  const rounded = Math.sign(value) * Math.round(Math.abs(value));
  return rounded === 0 ? 0 : rounded;
}

function clampInt32(value: number): number {
  return value < INT32_MIN ? INT32_MIN : value > INT32_MAX ? INT32_MAX : value;
}

/** World Position (m) → NetTransform position fields; chunkSize from Welcome.chunkSizeMeters. */
export function quantizePosition(
  position: Readonly<Vec3>,
  chunkSizeMeters: number,
  out: NetTransform,
): NetTransform {
  const chunkX = Math.floor(position.x / chunkSizeMeters);
  const chunkZ = Math.floor(position.z / chunkSizeMeters);
  out.chunkX = clampInt32(chunkX);
  out.chunkZ = clampInt32(chunkZ);
  out.x = clampInt32(roundHalfAway((position.x - chunkX * chunkSizeMeters) * UNITS_PER_METRE));
  out.y = clampInt32(roundHalfAway(position.y * UNITS_PER_METRE));
  out.z = clampInt32(roundHalfAway((position.z - chunkZ * chunkSizeMeters) * UNITS_PER_METRE));
  return out;
}

/** NetTransform position fields → World Position (m). */
export function dequantizePosition(
  transform: Readonly<NetTransform>,
  chunkSizeMeters: number,
  out: Vec3,
): Vec3 {
  out.x = transform.chunkX * chunkSizeMeters + transform.x / UNITS_PER_METRE;
  out.y = transform.y / UNITS_PER_METRE;
  out.z = transform.chunkZ * chunkSizeMeters + transform.z / UNITS_PER_METRE;
  return out;
}

/** Unit quaternion → smallest-three uint32. A zero quaternion counts as identity. */
export function quantizeRotation(rotation: Readonly<Quat>): number {
  let { x, y, z, w } = rotation;
  const length = Math.sqrt(x * x + y * y + z * z + w * w);
  if (length === 0 || !Number.isFinite(length)) {
    x = 0;
    y = 0;
    z = 0;
    w = 1;
  } else {
    x /= length;
    y /= length;
    z /= length;
    w /= length;
  }
  // Largest |component|; ties keep the lowest index of x, y, z, w.
  let index = 0;
  let largest = Math.abs(x);
  if (Math.abs(y) > largest) {
    index = 1;
    largest = Math.abs(y);
  }
  if (Math.abs(z) > largest) {
    index = 2;
    largest = Math.abs(z);
  }
  if (Math.abs(w) > largest) index = 3;
  const dropped = index === 0 ? x : index === 1 ? y : index === 2 ? z : w;
  const sign = dropped < 0 ? -1 : 1;
  // The other three in x, y, z, w order.
  const a = index === 0 ? y : x;
  const b = index <= 1 ? z : y;
  const c = index <= 2 ? w : z;
  return ((index << 30) | (packComponent(a * sign) << 20) | (packComponent(b * sign) << 10) |
    packComponent(c * sign)) >>> 0;
}

function packComponent(value: number): number {
  const scaled = roundHalfAway(((value * SQRT2 + 1) / 2) * ROTATION_MAX);
  return scaled < 0 ? 0 : scaled > ROTATION_MAX ? ROTATION_MAX : scaled;
}

function unpackComponent(bits: number): number {
  return ((bits / ROTATION_MAX) * 2 - 1) / SQRT2;
}

/** Smallest-three uint32 → unit quaternion (the largest component is non-negative). */
export function dequantizeRotation(packed: number, out: Quat): Quat {
  const index = packed >>> 30;
  const a = unpackComponent((packed >>> 20) & ROTATION_MAX);
  const b = unpackComponent((packed >>> 10) & ROTATION_MAX);
  const c = unpackComponent(packed & ROTATION_MAX);
  const largest = Math.sqrt(Math.max(0, 1 - a * a - b * b - c * c));
  switch (index) {
    case 0:
      out.x = largest;
      out.y = a;
      out.z = b;
      out.w = c;
      break;
    case 1:
      out.x = a;
      out.y = largest;
      out.z = b;
      out.w = c;
      break;
    case 2:
      out.x = a;
      out.y = b;
      out.z = largest;
      out.w = c;
      break;
    default:
      out.x = a;
      out.y = b;
      out.z = c;
      out.w = largest;
  }
  return out;
}

/** Velocity (m/s) → mm/s per axis, clamped to int32. */
export function quantizeVelocity(velocity: Readonly<Vec3>, out: NetVector): NetVector {
  out.x = clampInt32(roundHalfAway(velocity.x * UNITS_PER_METRE));
  out.y = clampInt32(roundHalfAway(velocity.y * UNITS_PER_METRE));
  out.z = clampInt32(roundHalfAway(velocity.z * UNITS_PER_METRE));
  return out;
}

/** mm/s → velocity (m/s). */
export function dequantizeVelocity(velocity: Readonly<NetVector>, out: Vec3): Vec3 {
  out.x = velocity.x / UNITS_PER_METRE;
  out.y = velocity.y / UNITS_PER_METRE;
  out.z = velocity.z / UNITS_PER_METRE;
  return out;
}
