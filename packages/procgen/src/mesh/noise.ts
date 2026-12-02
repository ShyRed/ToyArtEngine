/**
 * Seeded value noise (internal): lattice values from an integer hash, smoothly interpolated.
 * Pure 32-bit integer hashing, so the output only depends on (seed, position).
 *
 * @module
 */

import type { Seed } from "@toyart/core";

/** Value noise in [-1, 1] at a 3D point. */
export function valueNoise3(seed: Seed, x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const tx = smooth(x - xi), ty = smooth(y - yi), tz = smooth(z - zi);
  let result = 0;
  for (let corner = 0; corner < 8; corner++) {
    const dx = corner & 1, dy = (corner >> 1) & 1, dz = (corner >> 2) & 1;
    const weight = (dx ? tx : 1 - tx) * (dy ? ty : 1 - ty) * (dz ? tz : 1 - tz);
    result += weight * lattice(seed, xi + dx, yi + dy, zi + dz);
  }
  return result;
}

/** Value noise in [-1, 1] at a 2D point. */
export function valueNoise2(seed: Seed, x: number, y: number): number {
  return valueNoise3(seed, x, y, 0.5);
}

/** A lattice value in [-1, 1]. */
function lattice(seed: Seed, x: number, y: number, z: number): number {
  let h = (seed >>> 0) ^ Math.imul(x | 0, 0x8da6b343);
  h = fmix32(h ^ Math.imul(y | 0, 0xd8163841));
  h = fmix32(h ^ Math.imul(z | 0, 0xcb1ab31f));
  return (h / 4294967296) * 2 - 1;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function fmix32(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}
